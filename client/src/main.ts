import * as THREE from 'three';
import {
  CLASS_TIMETABLE,
  COLLEGE_ORIGIN,
  DAY_LENGTH_SECONDS,
  DEFAULT_AVATAR_CONFIG,
  MAX_PLAYERS,
  OSM_ATTRIBUTION,
  SHOPS,
  SHOP_ITEMS,
  SHOWROOM_CARS,
  STARTING_GAME_HOUR,
  STARTING_STATS,
  formatGameClock,
  getActiveTimetableSlot,
  isGenericOrEmailDisplayName,
  isValidRoomCode,
  localMetersToLatLon,
  normalizeRoomCode,
  resolvePreferredDisplayName,
  sanitizeDisplayName,
  type AvatarConfig,
  type FastTravelPoint,
  type HealthResponse,
  type InteractableDef,
  type PlayerStats,
  type QuestProgressRecord,
  type RemotePlayerSnapshot,
  type ShopDef,
} from '@campus-life/shared';
import { createPlayerRig } from './entities/playerModel.js';
import { NPC_DEFS } from './entities/npcs.js';
import { RemotePlayersManager } from './entities/remotePlayers.js';
import { OsmWorld } from './scene/osmWorld.js';
import { PlayerController } from './controls/playerController.js';
import { Minimap } from './ui/minimap.js';
import { applyDayNightLighting } from './ui/dayNight.js';
import { renderNpcDialogue, renderQuizResultModal } from './ui/npcModal.js';
import { AvatarCustomizerModal } from './ui/avatarModal.js';
import { GameNetworkClient, resolveServerBaseUrl } from './net/gameClient.js';
import {
  WAKE_MAX_AUTO_ATTEMPTS,
  getWakeBackoffMs,
  isLikelyWakeError,
  probeServerHealth,
} from './net/serverWake.js';
import {
  getCurrentAuthSession,
  isSupabaseConfigured,
  signInWithEmail,
  signOutSupabase,
  signUpWithEmail,
  type AuthSessionSummary,
} from './net/supabaseAuth.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const loadingOverlayEl = document.getElementById('loading-overlay')!;
const loadingStatusEl = document.getElementById('loading-status')!;
const wakeOverlayEl = document.getElementById('wake-overlay')!;
const wakeStatusEl = document.getElementById('wake-status')!;
const wakeRetryBtn = document.getElementById('wake-retry-btn') as HTMLButtonElement;
const wakeDismissBtn = document.getElementById('wake-dismiss-btn') as HTMLButtonElement;
const toastBarEl = document.getElementById('toast-bar')!;

const lobbyOverlayEl = document.getElementById('lobby-overlay')!;
const lobbyAlertEl = document.getElementById('lobby-alert')!;
const lobbyFootnoteEl = document.getElementById('lobby-footnote')!;
const authBoxEl = document.getElementById('auth-box')!;
const authTabSigninBtn = document.getElementById('auth-tab-signin') as HTMLButtonElement;
const authTabSignupBtn = document.getElementById('auth-tab-signup') as HTMLButtonElement;
const authForm = document.getElementById('auth-form') as HTMLFormElement;
const authEmailInput = document.getElementById('auth-email-input') as HTMLInputElement;
const authPasswordInput = document.getElementById('auth-password-input') as HTMLInputElement;
const authSubmitBtn = document.getElementById('auth-submit-btn') as HTMLButtonElement;
const signedInBarEl = document.getElementById('signed-in-bar')!;
const signedInEmailEl = document.getElementById('signed-in-email')!;
const signoutBtn = document.getElementById('signout-btn') as HTMLButtonElement;
const roomEntryBoxEl = document.getElementById('room-entry-box')!;

const playerNameInput = document.getElementById('player-name-input') as HTMLInputElement;
const roomCodeInput = document.getElementById('room-code-input') as HTMLInputElement;
const createRoomBtn = document.getElementById('create-room-btn') as HTMLButtonElement;
const joinRoomForm = document.getElementById('join-room-form') as HTMLFormElement;
const joinRoomBtn = document.getElementById('join-room-btn') as HTMLButtonElement;
const reconnectBtn = document.getElementById('reconnect-btn') as HTMLButtonElement;
const soloPlayBtn = document.getElementById('solo-play-btn') as HTMLButtonElement;

const roomBadgeEl = document.getElementById('room-badge')!;
const roomCodeTextEl = document.getElementById('room-code-text')!;
const roomCountTextEl = document.getElementById('room-count-text')!;
const copyCodeBtn = document.getElementById('copy-code-btn') as HTMLButtonElement;
const leaveRoomBtn = document.getElementById('leave-room-btn') as HTMLButtonElement;

const clockPillBtn = document.getElementById('clock-pill') as HTMLButtonElement;
const clockTimeEl = document.getElementById('clock-time')!;
const clockSlotEl = document.getElementById('clock-slot')!;
const bagBtn = document.getElementById('bag-btn') as HTMLButtonElement;
const bagCountEl = document.getElementById('bag-count')!;
const questCountEl = document.getElementById('quest-count')!;
const avatarBtn = document.getElementById('avatar-btn') as HTMLButtonElement;

const chatPanelEl = document.getElementById('chat-panel')!;
const chatLogEl = document.getElementById('chat-log')!;
const chatForm = document.getElementById('chat-form') as HTMLFormElement;
const chatInput = document.getElementById('chat-input') as HTMLInputElement;

const fpsEl = document.getElementById('fps-readout')!;
const areaLabelEl = document.getElementById('area-label')!;
const chunkReadoutEl = document.getElementById('chunk-readout')!;
const posEl = document.getElementById('pos-readout')!;
const speedEl = document.getElementById('speed-readout')!;
const actionBadgeEl = document.getElementById('action-badge')!;
const serverDotEl = document.getElementById('server-dot')!;
const serverLabelEl = document.getElementById('server-label')!;
const interactPromptEl = document.getElementById('interact-prompt')!;
const interactPromptTextEl = document.getElementById('interact-prompt-text')!;
const fastTravelListEl = document.getElementById('fast-travel-list')!;
const attributionEl = document.getElementById('osm-attribution')!;

const infoModalEl = document.getElementById('info-modal')!;
const infoTitleEl = document.getElementById('info-modal-title')!;
const infoBodyEl = document.getElementById('info-modal-body')!;
const infoExtraEl = document.getElementById('info-modal-extra')!;
const infoCloseBtn = document.getElementById('info-modal-close')!;
const infoOkBtn = document.getElementById('info-modal-ok')!;

attributionEl.textContent = OSM_ATTRIBUTION;

let currentGameHour = STARTING_GAME_HOUR;
let currentInventory: Record<string, number> = {};
let currentQuests: Record<string, QuestProgressRecord> = {};
let currentAvatar: AvatarConfig = {
  ...DEFAULT_AVATAR_CONFIG,
  alignment: { ...DEFAULT_AVATAR_CONFIG.alignment },
};
let localFacePreviewUrl: string | null = null;
let currentStats: PlayerStats = { ...STARTING_STATS };
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let openModalKind: 'none' | 'inventory' | 'shop' | 'other' = 'none';

const TRACKED_QUEST_IDS = [
  'hostel_routine_task',
  'web_dev_quiz',
  'web_dev_task',
  'java_oop_quiz',
  'java_oop_task',
  'showroom_tour_task',
];

function renderQuestCount(): void {
  const done = TRACKED_QUEST_IDS.filter((id) => currentQuests[id]?.status === 'completed').length;
  questCountEl.textContent = `${done}/${TRACKED_QUEST_IDS.length}`;
}

function showToast(text: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
  toastBarEl.textContent = text;
  toastBarEl.className = `toast-bar ${tone}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastBarEl.classList.add('hidden');
  }, 3200);
}

function renderStats(s: PlayerStats): void {
  currentStats = { ...s };
  (document.getElementById('stat-energy-val') as HTMLElement).textContent = String(Math.round(s.energy));
  (document.getElementById('stat-hunger-val') as HTMLElement).textContent = String(Math.round(s.hunger));
  (document.getElementById('stat-money-val') as HTMLElement).textContent = `₹${Math.round(s.money)}`;
  (document.getElementById('stat-att-val') as HTMLElement).textContent = `${Math.round(s.attendance)}%`;
  (document.getElementById('stat-xp-val') as HTMLElement).textContent = String(Math.round(s.xp));
  (document.getElementById('stat-energy-bar') as HTMLElement).style.width = `${Math.max(0, Math.min(100, s.energy))}%`;
  (document.getElementById('stat-hunger-bar') as HTMLElement).style.width = `${Math.max(0, Math.min(100, s.hunger))}%`;
}
renderStats(currentStats);

function renderBagCount(): void {
  const total = Object.values(currentInventory).reduce((acc, qty) => acc + qty, 0);
  bagCountEl.textContent = String(total);
}

function closeInfoModal(): void {
  infoModalEl.classList.add('hidden');
  openModalKind = 'none';
}
infoCloseBtn.addEventListener('click', closeInfoModal);
infoOkBtn.addEventListener('click', closeInfoModal);
infoModalEl.addEventListener('click', (e) => {
  if (e.target === infoModalEl) closeInfoModal();
});

function openInfoModal(item: InteractableDef): void {
  openModalKind = 'other';
  infoTitleEl.textContent = item.label;
  infoBodyEl.textContent = item.description ?? 'Bengaluru campus landmark.';
  const geo = localMetersToLatLon(item.x, item.z, COLLEGE_ORIGIN.lat, COLLEGE_ORIGIN.lon);
  infoExtraEl.innerHTML =
    `Location: <strong>${geo.lat.toFixed(5)}° N, ${geo.lon.toFixed(5)}° E</strong> · Data ${OSM_ATTRIBUTION}.`;
  infoModalEl.classList.remove('hidden');
}

function openShopModal(shopId: ShopDef['id']): void {
  const shop = SHOPS[shopId];
  if (!shop) return;
  openModalKind = 'shop';
  infoTitleEl.textContent = shop.name;
  infoBodyEl.textContent = `${shop.tagline} Your wallet: ₹${Math.round(currentStats.money)}.`;
  infoExtraEl.innerHTML = '';

  const list = document.createElement('div');
  list.className = 'menu-list';
  for (const itemId of shop.itemIds) {
    const item = SHOP_ITEMS[itemId];
    if (!item) continue;
    const row = document.createElement('div');
    row.className = 'menu-row';
    const meta = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'menu-row-title';
    title.textContent = item.name;
    const sub = document.createElement('div');
    sub.className = 'menu-row-sub';
    sub.textContent =
      item.category === 'stationery'
        ? `${item.description} (+${item.xpGain} XP)`
        : `${item.description} (+${item.hungerGain} hunger, +${item.energyGain} energy)`;
    meta.append(title, sub);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn primary';
    btn.textContent = `Buy ₹${item.price}`;
    btn.addEventListener('click', () => {
      if (!net.isConnected) {
        showToast('Join or create a room first to buy items.', 'warn');
        return;
      }
      net.sendBuyItem(shop.id, item.id);
    });
    row.append(meta, btn);
    list.appendChild(row);
  }
  infoExtraEl.appendChild(list);
  infoModalEl.classList.remove('hidden');
}

function openInventoryModal(): void {
  openModalKind = 'inventory';
  infoTitleEl.textContent = 'Your Bag & Items';
  const entries = Object.entries(currentInventory).filter(([, qty]) => qty > 0);
  infoBodyEl.textContent =
    entries.length === 0
      ? 'Your bag is empty. Visit Global Bite Canteen, RR Nagar Chai Adda, or Sunrise Kiosk!'
      : 'Click Eat / Use to restore hunger, energy, or XP.';
  infoExtraEl.innerHTML = '';

  if (entries.length > 0) {
    const list = document.createElement('div');
    list.className = 'menu-list';
    for (const [itemId, qty] of entries) {
      const item = SHOP_ITEMS[itemId];
      if (!item) continue;
      const row = document.createElement('div');
      row.className = 'menu-row';
      const meta = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'menu-row-title';
      title.textContent = `${item.name} ×${qty}`;
      const sub = document.createElement('div');
      sub.className = 'menu-row-sub';
      sub.textContent =
        item.category === 'stationery'
          ? 'Review notes for +10 XP'
          : `+${item.hungerGain} hunger, +${item.energyGain} energy`;
      meta.append(title, sub);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-btn primary';
      btn.textContent = item.category === 'stationery' ? 'Study' : 'Eat / Drink';
      btn.addEventListener('click', () => {
        net.sendUseItem(item.id);
      });
      row.append(meta, btn);
      list.appendChild(row);
    }
    infoExtraEl.appendChild(list);
  }
  infoModalEl.classList.remove('hidden');
}

function openCarModal(carId: string): void {
  const car = SHOWROOM_CARS.find((c) => c.id === carId);
  if (!car) return;
  openModalKind = 'other';
  infoTitleEl.textContent = `${car.brand} ${car.name}`;
  infoBodyEl.textContent = car.note;
  infoExtraEl.innerHTML =
    `<strong>Category:</strong> ${car.category}<br/>` +
    `<strong>Price:</strong> ${car.priceLabel}<br/>` +
    `<strong>Range / Mileage:</strong> ${car.rangeOrMileage}<br/>` +
    `<strong>Top Speed:</strong> ${car.topSpeed}<br/>` +
    `<em>Display model only — driving is out of scope for v1.</em>`;
  infoModalEl.classList.remove('hidden');
}

function openTimetableModal(): void {
  openModalKind = 'other';
  const active = getActiveTimetableSlot(currentGameHour);
  infoTitleEl.textContent = `Class Timetable · ${formatGameClock(currentGameHour)}`;
  infoBodyEl.textContent = 'Day/night cycle runs continuously (12 real minutes = 24 in-game hours).';
  const table = document.createElement('table');
  table.className = 'timetable-table';
  for (const slot of CLASS_TIMETABLE) {
    const tr = document.createElement('tr');
    if (slot.id === active.id) tr.className = 'active-slot';
    const timeTd = document.createElement('td');
    timeTd.className = 'mono';
    timeTd.textContent = `${formatGameClock(slot.startHour)}–${formatGameClock(slot.endHour)}`;
    const titleTd = document.createElement('td');
    titleTd.textContent = slot.faculty ? `${slot.title} (${slot.faculty})` : slot.title;
    tr.append(timeTd, titleTd);
    table.appendChild(tr);
  }
  infoExtraEl.innerHTML = '';
  infoExtraEl.appendChild(table);
  infoModalEl.classList.remove('hidden');
}

clockPillBtn.addEventListener('click', openTimetableModal);
bagBtn.addEventListener('click', openInventoryModal);

const avatarModal = new AvatarCustomizerModal({
  getUserId: () => activeAuth?.userId ?? null,
  getDisplayName: () => {
    const saved = localStorage.getItem('campus_display_name') ?? '';
    return sanitizeDisplayName(playerNameInput.value || saved || 'Student');
  },
  getCurrentConfig: () => currentAvatar,
  isSupabaseOnline: () => isSupabaseConfigured && Boolean(activeAuth),
  onApplyLocal: (config, localUrl) => {
    currentAvatar = { ...config, alignment: { ...config.alignment } };
    localFacePreviewUrl = localUrl;
    playerRig.applyAppearance(currentAvatar, localUrl ?? currentAvatar.signedFaceUrl ?? null);
  },
  onSaveServer: (config) => {
    if (net.isConnected) {
      net.sendSaveAvatar(config);
    } else {
      showToast(
        config.isPreset ? 'Preset character applied locally.' : 'Avatar preview applied! Join a room to persist.',
        'info'
      );
    }
  },
  onSaveDisplayName: (rawName) => {
    const clean = sanitizeDisplayName(rawName);
    localStorage.setItem('campus_display_name', clean);
    playerNameInput.value = clean;
    if (activeAuth) activeAuth.displayName = clean;
    if (net.isConnected) {
      net.sendSetDisplayName(clean);
    } else {
      showToast(`Display name set to ${clean}.`, 'success');
    }
  },
  onDeleteServer: () => {
    localFacePreviewUrl = null;
    if (net.isConnected) {
      net.sendDeleteAvatar();
    } else {
      showToast('Avatar cleared and reset to default preset.', 'info');
    }
  },
  onToast: showToast,
});

avatarBtn.addEventListener('click', () => {
  avatarModal.open();
});
window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.code === 'KeyI' && !e.repeat && lobbyOverlayEl.classList.contains('hidden')) {
    if (openModalKind === 'inventory') closeInfoModal();
    else openInventoryModal();
  }
});

// Renderer setup (Three.js r188: PCFShadowMap)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcde2f0);
scene.fog = new THREE.FogExp2(0xd8e4e6, 0.00105);

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.3, 2800);

const hemiLight = new THREE.HemisphereLight(0xd4ebff, 0x899b6d, 0.98);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.85);
sunLight.position.set(160, 260, 140);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 20;
sunLight.shadow.camera.far = 700;
sunLight.shadow.camera.left = -160;
sunLight.shadow.camera.right = 160;
sunLight.shadow.camera.top = 160;
sunLight.shadow.camera.bottom = -160;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);
scene.add(sunLight.target);

const world = new OsmWorld();
scene.add(world.skyDome);
scene.add(world.group);

const playerRig = createPlayerRig();
scene.add(playerRig.root);

const remotePlayers = new RemotePlayersManager();
scene.add(remotePlayers.group);

const minimap = new Minimap(minimapCanvas);

let latestPlayers: RemotePlayerSnapshot[] = [];
let latestFriends: RemotePlayerSnapshot[] = [];
let fastTravelTargets: FastTravelPoint[] = [];
let activeFastTravelId: FastTravelPoint['id'] = 'hostel';

function showLobbyAlert(message: string): void {
  lobbyAlertEl.textContent = message;
  lobbyAlertEl.classList.remove('hidden');
}

function clearLobbyAlert(): void {
  lobbyAlertEl.textContent = '';
  lobbyAlertEl.classList.add('hidden');
}

function setLobbyBusy(busy: boolean): void {
  createRoomBtn.disabled = busy;
  joinRoomBtn.disabled = busy;
  reconnectBtn.disabled = busy;
}

function appendChatMessage(name: string, text: string, distanceMeters?: number): void {
  const row = document.createElement('div');
  row.className = 'chat-msg';
  const strong = document.createElement('strong');
  strong.textContent = distanceMeters && distanceMeters > 0 ? `${name} (${distanceMeters}m): ` : `${name}: `;
  row.appendChild(strong);
  row.appendChild(document.createTextNode(text));
  chatLogEl.appendChild(row);
  while (chatLogEl.children.length > 18) {
    chatLogEl.removeChild(chatLogEl.firstChild!);
  }
  chatLogEl.scrollTop = chatLogEl.scrollHeight;
}

function enterRoomUI(code: string): void {
  lobbyOverlayEl.classList.add('hidden');
  clearLobbyAlert();
  roomBadgeEl.classList.remove('hidden');
  chatPanelEl.classList.remove('hidden');
  roomCodeTextEl.textContent = code;
  roomCountTextEl.textContent = `1/${MAX_PLAYERS}`;
  net.sendMove(
    controller.state.x,
    controller.state.z,
    controller.state.yaw,
    controller.state.action,
    true,
    controller.state.y,
    controller.state.seatId
  );
}

function exitRoomToLobby(alertMessage?: string): void {
  remotePlayers.clear();
  latestPlayers = [];
  latestFriends = [];
  currentInventory = {};
  currentQuests = {};
  renderBagCount();
  renderQuestCount();
  roomBadgeEl.classList.add('hidden');
  chatPanelEl.classList.add('hidden');
  lobbyOverlayEl.classList.remove('hidden');
  const saved = net.hasSavedReconnect();
  if (saved) {
    reconnectBtn.textContent = `Reconnect to room ${saved}`;
    reconnectBtn.classList.remove('hidden');
  } else {
    reconnectBtn.classList.add('hidden');
  }
  if (alertMessage) showLobbyAlert(alertMessage);
}

function openNpcById(npcId: string): void {
  const npc = NPC_DEFS.find((n) => n.id === npcId);
  if (!npc) return;
  openModalKind = 'other';
  renderNpcDialogue(npc, npc.dialogueStartId, currentQuests, {
    onOpenShop: openShopModal,
    onSubmitQuiz: (questId, answers) => net.sendSubmitQuiz(questId, answers),
    onSubmitTask: (questId, selectedIndex) => net.sendSubmitTask(questId, selectedIndex),
    onDialogueStep: (id, nodeId) => net.sendDialogueStep(id, nodeId),
    isConnected: () => net.isConnected,
    onWarnOffline: (msg) => showToast(msg, 'warn'),
    renderIntoModal: (title, body, contentEl) => {
      infoTitleEl.textContent = title;
      infoBodyEl.textContent = body;
      infoExtraEl.innerHTML = '';
      infoExtraEl.appendChild(contentEl);
      infoModalEl.classList.remove('hidden');
    },
    closeModal: closeInfoModal,
  });
}

function handleInteract(item: InteractableDef): void {
  if (item.kind === 'npc' && item.refId) {
    openNpcById(item.refId);
  } else if (item.kind === 'shop' && item.refId) {
    openShopModal(item.refId as ShopDef['id']);
  } else if (item.kind === 'bed') {
    if (!net.isConnected) {
      showToast('Join a room to rest and save energy.', 'warn');
      return;
    }
    net.sendRestBed();
  } else if (item.kind === 'class') {
    if (!net.isConnected) {
      showToast('Join a room to mark attendance & earn XP.', 'warn');
      return;
    }
    net.sendAttendClass();
  } else if (item.kind === 'car' && item.refId) {
    openCarModal(item.refId);
  }
}

const controller = new PlayerController(
  canvas,
  camera,
  (px, pz, nx, nz, r) => world.resolveCollision(px, pz, nx, nz, r),
  world.interactables,
  {
    onInteractInfo: openInfoModal,
    onInteract: handleInteract,
    onReset: () => {
      void world.preloadAround(controller.state.x, controller.state.z);
      net.sendFastTravel('hostel');
    },
    isSeatOccupied: (seatId) => latestFriends.some((f) => f.seatId === seatId),
    onRequestSit: (item) => {
      if (!net.isConnected) return false;
      net.sendSitRequest(item.id, item.benchId);
      return true;
    },
    onStandUp: () => {
      if (net.isConnected) {
        net.sendStandUp();
      }
    },
    onWarn: (message) => showToast(message, 'warn'),
  }
);

const net = new GameNetworkClient({
  onPlayersSnapshot: (players, selfSessionId) => {
    latestPlayers = players;
    latestFriends = players.filter((p) => p.sessionId !== selfSessionId);
    remotePlayers.syncSnapshot(players, selfSessionId);
    roomCountTextEl.textContent = `${players.length}/${MAX_PLAYERS}`;
    if (net.roomCode) roomCodeTextEl.textContent = net.roomCode;
    const self = players.find((p) => p.sessionId === selfSessionId);
    if (self) {
      renderStats(self.stats);
      if (self.displayName && !isGenericOrEmailDisplayName(self.displayName, activeAuth?.email)) {
        if (playerNameInput.value !== self.displayName) {
          playerNameInput.value = self.displayName;
        }
        localStorage.setItem('campus_display_name', self.displayName);
      }
    }
  },
  onGameHour: (hour) => {
    currentGameHour = hour;
  },
  onInventory: (items) => {
    currentInventory = { ...items };
    renderBagCount();
    if (openModalKind === 'inventory') {
      openInventoryModal();
    }
  },
  onQuestSync: (quests) => {
    currentQuests = { ...quests };
    renderQuestCount();
  },
  onQuizResult: (result) => {
    renderQuizResultModal(result, (title, body, contentEl) => {
      infoTitleEl.textContent = title;
      infoBodyEl.textContent = body;
      infoExtraEl.innerHTML = '';
      infoExtraEl.appendChild(contentEl);
      infoModalEl.classList.remove('hidden');
    });
  },
  onAvatarSync: ({ sessionId, avatar }) => {
    if (sessionId === net.sessionId) {
      currentAvatar = { ...avatar, alignment: { ...avatar.alignment } };
      playerRig.applyAppearance(currentAvatar, avatar.signedFaceUrl ?? localFacePreviewUrl);
    } else {
      remotePlayers.applyAvatar(sessionId, avatar);
    }
  },
  onSeatAssigned: (seat) => {
    controller.applySeat(seat);
  },
  onSeatDenied: () => {
    controller.clearSeatIfDenied();
  },
  onToast: ({ text, tone }) => {
    showToast(text, tone);
  },
  onTeleported: ({ x, z, yaw, targetId }) => {
    activeFastTravelId = targetId;
    updateActiveFastTravelButtons();
    controller.teleport(x, z, yaw);
    void world.preloadAround(x, z);
  },
  onDuplicateLogin: (message) => {
    exitRoomToLobby(message);
  },
  onDisconnected: (reason) => {
    exitRoomToLobby(reason);
  },
  onChat: (msg) => {
    appendChatMessage(msg.displayName, msg.text, msg.distanceMeters);
  },
});

// Wire Auth & Lobby controls
let authMode: 'signin' | 'signup' = 'signin';
let activeAuth: AuthSessionSummary | null = null;

function syncAuthUI(): void {
  if (!isSupabaseConfigured) {
    authBoxEl.classList.add('hidden');
    signedInBarEl.classList.add('hidden');
    roomEntryBoxEl.classList.remove('hidden');
    lobbyFootnoteEl.innerHTML = 'Guest mode (<code>OFFLINE=true</code>) · In-memory autosave active (60s + events).';
    return;
  }
  lobbyFootnoteEl.textContent = 'Supabase Auth active · Progress autosaves every 60s and on key events.';
  if (activeAuth) {
    authBoxEl.classList.add('hidden');
    signedInBarEl.classList.remove('hidden');
    signedInEmailEl.textContent = activeAuth.email;
    roomEntryBoxEl.classList.remove('hidden');
    const preferredName = resolvePreferredDisplayName({
      requested: localStorage.getItem('campus_display_name') ?? undefined,
      savedProfile: playerNameInput.value || undefined,
      authMetadata: activeAuth.displayName || undefined,
      email: activeAuth.email,
    });
    if (preferredName && preferredName !== 'Student') {
      playerNameInput.value = preferredName;
    }
  } else {
    authBoxEl.classList.remove('hidden');
    signedInBarEl.classList.add('hidden');
    roomEntryBoxEl.classList.add('hidden');
  }
}

authTabSigninBtn.addEventListener('click', () => {
  authMode = 'signin';
  authTabSigninBtn.classList.add('active');
  authTabSignupBtn.classList.remove('active');
  authSubmitBtn.textContent = 'Sign In';
  clearLobbyAlert();
});

authTabSignupBtn.addEventListener('click', () => {
  authMode = 'signup';
  authTabSignupBtn.classList.add('active');
  authTabSigninBtn.classList.remove('active');
  authSubmitBtn.textContent = 'Create Account';
  clearLobbyAlert();
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearLobbyAlert();
  const email = authEmailInput.value.trim();
  const password = authPasswordInput.value;
  const fallbackName = resolvePreferredDisplayName({
    requested: playerNameInput.value || undefined,
    savedProfile: localStorage.getItem('campus_display_name') ?? undefined,
    authMetadata: email.split('@')[0] || 'Student',
    email,
  });
  authSubmitBtn.disabled = true;
  try {
    if (authMode === 'signin') {
      activeAuth = await signInWithEmail(email, password);
    } else {
      const res = await signUpWithEmail(email, password, fallbackName);
      if (res.needsEmailConfirm) {
        showLobbyAlert('Account created! Please check your email to confirm, then sign in.');
        return;
      }
      activeAuth = res.session;
    }
    syncAuthUI();
  } catch (err) {
    showLobbyAlert((err as Error).message);
  } finally {
    authSubmitBtn.disabled = false;
  }
});

signoutBtn.addEventListener('click', async () => {
  await net.leave();
  await signOutSupabase();
  activeAuth = null;
  syncAuthUI();
});

const savedName = localStorage.getItem('campus_display_name') ?? '';
playerNameInput.value = savedName || `Student${Math.floor(10 + Math.random() * 89)}`;

roomCodeInput.addEventListener('input', () => {
  roomCodeInput.value = normalizeRoomCode(roomCodeInput.value);
});

createRoomBtn.addEventListener('click', async () => {
  clearLobbyAlert();
  const displayName = sanitizeDisplayName(playerNameInput.value);
  localStorage.setItem('campus_display_name', displayName);
  setLobbyBusy(true);
  try {
    const code = await net.createRoom(displayName, activeAuth?.userId, activeAuth?.accessToken);
    enterRoomUI(code);
    appendChatMessage('System', `Room ${code} created! You spawned in Hostel Room 204.`);
  } catch (err) {
    if (isLikelyWakeError(err)) {
      startWakeRetryLoop('Connecting to sleeping server…');
    } else {
      showLobbyAlert(`Could not create room: ${(err as Error).message}`);
    }
  } finally {
    setLobbyBusy(false);
  }
});

joinRoomForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearLobbyAlert();
  const displayName = sanitizeDisplayName(playerNameInput.value);
  const code = normalizeRoomCode(roomCodeInput.value);
  if (!isValidRoomCode(code)) {
    showLobbyAlert('Please enter a valid 6-character room code.');
    return;
  }
  localStorage.setItem('campus_display_name', displayName);
  setLobbyBusy(true);
  try {
    const joinedCode = await net.joinByCode(code, displayName, activeAuth?.userId, activeAuth?.accessToken);
    enterRoomUI(joinedCode);
    appendChatMessage('System', `Joined room ${joinedCode}.`);
  } catch (err) {
    if (isLikelyWakeError(err)) {
      startWakeRetryLoop('Connecting to sleeping server…');
    } else {
      showLobbyAlert((err as Error).message);
    }
  } finally {
    setLobbyBusy(false);
  }
});

reconnectBtn.addEventListener('click', async () => {
  clearLobbyAlert();
  setLobbyBusy(true);
  try {
    const code = await net.tryReconnect();
    if (code) {
      enterRoomUI(code);
      appendChatMessage('System', `Reconnected to room ${code}.`);
    } else {
      reconnectBtn.classList.add('hidden');
      showLobbyAlert('Previous room expired. Create or join a new room.');
    }
  } finally {
    setLobbyBusy(false);
  }
});

soloPlayBtn.addEventListener('click', () => {
  clearLobbyAlert();
  lobbyOverlayEl.classList.add('hidden');
  showToast('Exploring in solo preview — press E to interact or I for Bag.', 'info');
});

copyCodeBtn.addEventListener('click', async () => {
  if (!net.roomCode) return;
  try {
    await navigator.clipboard.writeText(net.roomCode);
    copyCodeBtn.textContent = 'Copied!';
    setTimeout(() => {
      copyCodeBtn.textContent = 'Copy';
    }, 1200);
  } catch {
    copyCodeBtn.textContent = net.roomCode;
  }
});

leaveRoomBtn.addEventListener('click', async () => {
  await net.leave();
  exitRoomToLobby();
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  net.sendChat(text);
  chatInput.value = '';
  chatInput.blur();
});

function updateActiveFastTravelButtons(): void {
  const buttons = fastTravelListEl.querySelectorAll<HTMLButtonElement>('.ft-btn');
  buttons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.ftId === activeFastTravelId);
  });
}

async function travelTo(target: FastTravelPoint): Promise<void> {
  activeFastTravelId = target.id;
  updateActiveFastTravelButtons();
  loadingStatusEl.textContent = `Travelling to ${target.label}…`;
  loadingOverlayEl.classList.remove('hidden');
  await world.preloadAround(target.x, target.z);
  const arriveDx = target.id === 'showroom-hub' ? -8.0 : 0;
  const arriveDz = target.id === 'showroom-hub' ? -4.5 : 0;
  const arriveYaw =
    target.id === 'showroom-hub' || target.id === 'food-street' ? Math.PI : target.yaw;
  controller.teleport(target.x + arriveDx, target.z + arriveDz, arriveYaw);
  if (net.isConnected) {
    net.sendFastTravel(target.id);
  }
  loadingOverlayEl.classList.add('hidden');
}

function buildFastTravelUI(targets: FastTravelPoint[]): void {
  fastTravelTargets = targets;
  fastTravelListEl.innerHTML = '';
  const shortLabels: Record<FastTravelPoint['id'], string> = {
    college: 'College',
    hostel: 'Hostel',
    'food-street': 'Food Street',
    'showroom-hub': 'Showroom',
  };
  for (const ft of targets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ft-btn${ft.id === activeFastTravelId ? ' active' : ''}`;
    btn.dataset.ftId = ft.id;
    btn.id = `ft-btn-${ft.id}`;
    btn.textContent = shortLabels[ft.id] ?? ft.label;
    btn.title = ft.subtitle;
    btn.addEventListener('click', () => {
      void travelTo(ft);
    });
    fastTravelListEl.appendChild(btn);
  }
}

let wakeAttempt = 0;
let wakeTimer: ReturnType<typeof setTimeout> | null = null;
let wakeCountdownTimer: ReturnType<typeof setInterval> | null = null;
let wakeDismissed = false;
let wakeInFlight = false;

function stopWakeRetryLoop(): void {
  if (wakeTimer) {
    clearTimeout(wakeTimer);
    wakeTimer = null;
  }
  if (wakeCountdownTimer) {
    clearInterval(wakeCountdownTimer);
    wakeCountdownTimer = null;
  }
  wakeOverlayEl.classList.add('hidden');
}

function renderServerOnline(data: HealthResponse): void {
  serverDotEl.className = 'status-dot online';
  serverLabelEl.textContent = `OK · ${data.mode === 'offline' ? 'Offline Guest' : 'Supabase'}`;
}

function scheduleNextWakeProbe(): void {
  if (wakeAttempt >= WAKE_MAX_AUTO_ATTEMPTS) {
    wakeStatusEl.textContent = 'Still unreachable after 10 tries. Click Retry Now or explore offline.';
    serverDotEl.className = 'status-dot offline';
    serverLabelEl.textContent = 'Server offline';
    return;
  }
  const delayMs = getWakeBackoffMs(wakeAttempt);
  let remainingSec = Math.ceil(delayMs / 1000);
  wakeStatusEl.textContent = `Attempt ${wakeAttempt} of ${WAKE_MAX_AUTO_ATTEMPTS} · Retrying in ${remainingSec}s…`;
  if (wakeCountdownTimer) clearInterval(wakeCountdownTimer);
  wakeCountdownTimer = setInterval(() => {
    remainingSec = Math.max(0, remainingSec - 1);
    wakeStatusEl.textContent = `Attempt ${wakeAttempt} of ${WAKE_MAX_AUTO_ATTEMPTS} · Retrying in ${remainingSec}s…`;
    if (remainingSec <= 0 && wakeCountdownTimer) {
      clearInterval(wakeCountdownTimer);
      wakeCountdownTimer = null;
    }
  }, 1000);

  if (wakeTimer) clearTimeout(wakeTimer);
  wakeTimer = setTimeout(() => {
    void runWakeProbe(false);
  }, delayMs);
}

async function runWakeProbe(manual: boolean): Promise<void> {
  if (wakeInFlight) return;
  wakeInFlight = true;
  wakeRetryBtn.disabled = true;
  if (manual) {
    if (wakeTimer) clearTimeout(wakeTimer);
    if (wakeCountdownTimer) clearInterval(wakeCountdownTimer);
  }
  wakeStatusEl.textContent = 'Pinging /health…';
  serverDotEl.className = 'status-dot waking';
  serverLabelEl.textContent = 'Waking up…';

  try {
    const { http } = resolveServerBaseUrl();
    const res = await probeServerHealth(http, 4500);
    if (res.ok) {
      const wasWaking = !wakeOverlayEl.classList.contains('hidden');
      stopWakeRetryLoop();
      wakeAttempt = 0;
      wakeDismissed = false;
      renderServerOnline(res.data);
      if (wasWaking) {
        showToast('Server is awake and ready!', 'success');
      }
      return;
    }
    wakeAttempt += 1;
    if (!wakeDismissed) {
      wakeOverlayEl.classList.remove('hidden');
    }
    wakeStatusEl.textContent = `${res.reason} — scheduling retry…`;
    scheduleNextWakeProbe();
  } finally {
    wakeInFlight = false;
    wakeRetryBtn.disabled = false;
  }
}

function startWakeRetryLoop(initialMessage?: string): void {
  wakeDismissed = false;
  wakeAttempt = 0;
  wakeOverlayEl.classList.remove('hidden');
  if (initialMessage) {
    wakeStatusEl.textContent = initialMessage;
  }
  void runWakeProbe(true);
}

wakeRetryBtn.addEventListener('click', () => {
  wakeDismissed = false;
  void runWakeProbe(true);
});

wakeDismissBtn.addEventListener('click', () => {
  wakeDismissed = true;
  stopWakeRetryLoop();
  lobbyOverlayEl.classList.add('hidden');
  showToast('Exploring offline preview — click Create/Join later once server wakes.', 'info');
});

async function checkServerHealth(): Promise<void> {
  const { http } = resolveServerBaseUrl();
  const res = await probeServerHealth(http, 4500);
  if (res.ok) {
    renderServerOnline(res.data);
    return;
  }
  // Only show the waking-up overlay when the server fails to respond promptly
  serverDotEl.className = 'status-dot waking';
  serverLabelEl.textContent = 'Waking up…';
  wakeAttempt = 1;
  wakeOverlayEl.classList.remove('hidden');
  wakeStatusEl.textContent = `${res.reason} — waking server automatically…`;
  scheduleNextWakeProbe();
}
void checkServerHealth();

function handleResize(): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}
window.addEventListener('resize', handleResize);

const timer = new THREE.Timer();
timer.connect(document);

let frameCount = 0;
let fpsAccum = 0;
let hudTick = 0;
let chunkTick = 0;
let rafId = 0;

function animate(): void {
  rafId = requestAnimationFrame(animate);
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);

  if (!net.isConnected) {
    // Advance local preview clock smoothly while in lobby
    currentGameHour = (currentGameHour + (dt * 24) / DAY_LENGTH_SECONDS) % 24;
  }

  const typingInInput =
    document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA';
  if (!typingInInput && lobbyOverlayEl.classList.contains('hidden') && openModalKind === 'none') {
    controller.update(dt);
  } else {
    controller.update(0);
  }

  playerRig.root.position.set(controller.state.x, controller.state.y, controller.state.z);
  playerRig.root.rotation.y = controller.state.yaw;
  playerRig.updateAnimation(controller.state.action, dt);

  remotePlayers.update(dt);
  world.updateNpcs(dt);

  if (net.isConnected && lobbyOverlayEl.classList.contains('hidden')) {
    net.sendMove(
      controller.state.x,
      controller.state.z,
      controller.state.yaw,
      controller.state.action,
      false,
      controller.state.y,
      controller.state.seatId
    );
  }

  applyDayNightLighting(
    currentGameHour,
    scene,
    sunLight,
    hemiLight,
    world.glowMaterials,
    controller.state.x,
    controller.state.z
  );
  sunLight.target.position.set(controller.state.x, 0, controller.state.z);
  world.skyDome.position.set(controller.state.x, 0, controller.state.z);

  renderer.render(scene, camera);

  frameCount++;
  fpsAccum += dt;
  hudTick += dt;
  chunkTick += dt;

  if (chunkTick >= 0.75) {
    chunkTick = 0;
    world.updateAround(controller.state.x, controller.state.z);
  }

  if (fpsAccum >= 0.5) {
    const fps = Math.round(frameCount / fpsAccum);
    fpsEl.textContent = `${fps} FPS`;
    frameCount = 0;
    fpsAccum = 0;
  }

  if (hudTick >= 0.08) {
    hudTick = 0;
    const geo = localMetersToLatLon(
      controller.state.x,
      controller.state.z,
      COLLEGE_ORIGIN.lat,
      COLLEGE_ORIGIN.lon
    );
    posEl.textContent = `${geo.lat.toFixed(5)}° N, ${geo.lon.toFixed(5)}° E`;
    speedEl.textContent = `${controller.state.speed.toFixed(1)} m/s`;
    areaLabelEl.textContent = world.getAreaLabel(controller.state.x, controller.state.z);

    clockTimeEl.textContent = formatGameClock(currentGameHour);
    const activeSlot = getActiveTimetableSlot(currentGameHour);
    clockSlotEl.textContent = activeSlot.title.split('(')[0].trim();

    const totalChunks = world.manifest?.stats.chunksTotal ?? 0;
    chunkReadoutEl.textContent = `Chunks: ${world.getLoadedChunkCount()} / ${totalChunks}`;

    const act = controller.state.action;
    actionBadgeEl.textContent = act.charAt(0).toUpperCase() + act.slice(1);
    actionBadgeEl.className = `action-badge ${act}`;

    if (act === 'sit') {
      interactPromptTextEl.textContent = 'Stand up';
      interactPromptEl.classList.remove('hidden');
    } else if (controller.state.nearestInteractable && lobbyOverlayEl.classList.contains('hidden')) {
      interactPromptTextEl.textContent = controller.state.nearestInteractable.prompt;
      interactPromptEl.classList.remove('hidden');
    } else {
      interactPromptEl.classList.add('hidden');
    }

    minimap.render(
      world,
      controller.state.x,
      controller.state.z,
      controller.state.yaw,
      fastTravelTargets,
      latestFriends
    );
  }
}

async function boot(): Promise<void> {
  try {
    activeAuth = await getCurrentAuthSession();
    syncAuthUI();

    const manifest = await world.loadManifest();
    buildFastTravelUI(manifest.fastTravel);
    // Default spawn: Hostel Room 204!
    const hostel = manifest.fastTravel.find((f) => f.id === 'hostel') ?? manifest.fastTravel[0];
    if (hostel) {
      controller.setSpawn(hostel.x + 2.2, hostel.z + 2.4, Math.PI - 0.38);
      loadingStatusEl.textContent = `Preparing Hostel Room 204 & ${manifest.stats.osmBuildings.toLocaleString()} OSM buildings…`;
      await world.preloadAround(hostel.x, hostel.z);
    }
    loadingOverlayEl.classList.add('hidden');
    exitRoomToLobby();

    const saved = net.hasSavedReconnect();
    if (saved) {
      reconnectBtn.textContent = `Reconnect to room ${saved}`;
      reconnectBtn.classList.remove('hidden');
    }

    animate();
  } catch (err) {
    console.error('Failed to boot Campus Life client:', err);
    loadingStatusEl.textContent = `Map failed to load: ${(err as Error).message}`;
  }
}

void boot();

declare global {
  interface Window {
    __campusGame?: {
      phase: number;
      getRoomCode: () => string;
      getPlayerCount: () => number;
      getGameHour: () => number;
      getStats: () => PlayerStats;
      getInventory: () => Record<string, number>;
      openShop: (id: ShopDef['id']) => void;
      openTimetable: () => void;
      showWakeOverlay: () => void;
    };
  }
}
window.__campusGame = {
  phase: 8,
  getRoomCode: () => net.roomCode,
  getPlayerCount: () => latestPlayers.length,
  getGameHour: () => currentGameHour,
  getStats: () => currentStats,
  getInventory: () => currentInventory,
  openShop: openShopModal,
  openTimetable: openTimetableModal,
  showWakeOverlay: () => {
    wakeOverlayEl.classList.remove('hidden');
    wakeStatusEl.textContent = 'Preview: Attempt 2 of 10 · Retrying in 4s…';
  },
};

window.addEventListener('beforeunload', () => {
  stopWakeRetryLoop();
  cancelAnimationFrame(rafId);
  controller.dispose();
  timer.dispose();
  renderer.dispose();
});
