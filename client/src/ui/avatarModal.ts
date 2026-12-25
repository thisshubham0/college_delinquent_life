import * as THREE from 'three';
import {
  DEFAULT_AVATAR_CONFIG,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFIT_PRESETS,
  SKIN_TONES,
  sanitizeDisplayName,
  type AvatarConfig,
} from '@campus-life/shared';
import { createPlayerRig } from '../entities/playerModel.js';
import {
  detectFaceBoundsInBrowser,
  renderCroppedFaceTexture,
  type FaceCropBounds,
} from '../avatar/faceLandmarker.js';
import { uploadCroppedFaceTexture } from '../avatar/avatarStorage.js';

export interface AvatarModalCallbacks {
  getUserId: () => string | null;
  getDisplayName: () => string;
  getCurrentConfig: () => AvatarConfig;
  isSupabaseOnline: () => boolean;
  onApplyLocal: (config: AvatarConfig, localFaceDataUrl: string | null) => void;
  onSaveServer: (config: AvatarConfig) => void;
  onSaveDisplayName: (displayName: string) => void;
  onDeleteServer: () => void;
  onToast: (text: string, tone: 'info' | 'success' | 'warn') => void;
}

export class AvatarCustomizerModal {
  private readonly overlay: HTMLElement;
  private readonly previewCanvas: HTMLCanvasElement;
  private readonly statusEl: HTMLElement;
  private readonly consentCheck: HTMLInputElement;
  private readonly fileInput: HTMLInputElement;
  private readonly nameInput: HTMLInputElement;
  private readonly cb: AvatarModalCallbacks;

  private draft: AvatarConfig;
  private uploadedImg: HTMLImageElement | null = null;
  private cropBounds: FaceCropBounds | null = null;
  private croppedCanvas: HTMLCanvasElement | null = null;
  private localFaceDataUrl: string | null = null;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private previewRig: ReturnType<typeof createPlayerRig> | null = null;
  private rafId = 0;
  private isOpen = false;

  constructor(cb: AvatarModalCallbacks) {
    this.cb = cb;
    this.draft = {
      ...DEFAULT_AVATAR_CONFIG,
      alignment: { ...DEFAULT_AVATAR_CONFIG.alignment },
    };

    this.overlay = document.createElement('div');
    this.overlay.id = 'avatar-modal';
    this.overlay.className = 'modal-backdrop hidden';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');

    this.overlay.innerHTML = `
      <div class="modal-card avatar-card">
        <div class="modal-head">
          <h2>Customize 3D Character</h2>
          <button id="av-close-btn" class="icon-btn" type="button" aria-label="Close">×</button>
        </div>
        <div class="avatar-grid">
          <div class="avatar-preview-col">
            <canvas id="avatar-preview-canvas" width="220" height="260" class="avatar-preview-canvas"></canvas>
            <p class="avatar-note">Appearance only — every student shares the same skills &amp; stats.</p>
            <div class="avatar-upload-box">
              <label class="field-label" for="av-photo-input">Front-facing photo (browser-only)</label>
              <input id="av-photo-input" type="file" accept="image/png,image/jpeg,image/webp" class="file-input" />
              <label class="consent-row">
                <input id="av-consent-check" type="checkbox" />
                <span>I confirm I am uploading only my own face.</span>
              </label>
              <div id="av-status" class="avatar-status">Skip photo to keep a preset character.</div>
            </div>
          </div>

          <div class="avatar-controls-col">
            <div>
              <label class="field-label" for="av-display-name">Display Name</label>
              <input id="av-display-name" class="text-input" type="text" maxlength="20" placeholder="Your character name" autocomplete="nickname" />
            </div>

            <div>
              <div class="field-label">Face Alignment</div>
              <label class="slider-row"><span>Horizontal</span><input id="av-off-x" type="range" min="-0.3" max="0.3" step="0.01" value="0" /></label>
              <label class="slider-row"><span>Vertical</span><input id="av-off-y" type="range" min="-0.3" max="0.3" step="0.01" value="0" /></label>
              <label class="slider-row"><span>Zoom</span><input id="av-zoom" type="range" min="0.7" max="1.6" step="0.02" value="1" /></label>
            </div>

            <div>
              <div class="field-label">Skin Tone</div>
              <div id="av-skin-swatches" class="swatch-row"></div>
            </div>

            <div>
              <div class="field-label">Hair Style</div>
              <div id="av-hair-styles" class="chip-row"></div>
            </div>

            <div>
              <div class="field-label">Hair Color</div>
              <div id="av-hair-swatches" class="swatch-row"></div>
            </div>

            <div>
              <div class="field-label">Outfit</div>
              <div id="av-outfit-chips" class="chip-row"></div>
            </div>
          </div>
        </div>

        <div class="avatar-actions">
          <button id="av-delete-btn" class="mini-btn danger" type="button">Delete my avatar</button>
          <div class="avatar-actions-right">
            <button id="av-preset-btn" class="mini-btn" type="button">Skip (Use Preset)</button>
            <button id="av-save-btn" class="primary-btn" type="button">Save Avatar</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(this.overlay);

    this.previewCanvas = this.overlay.querySelector('#avatar-preview-canvas') as HTMLCanvasElement;
    this.statusEl = this.overlay.querySelector('#av-status') as HTMLElement;
    this.consentCheck = this.overlay.querySelector('#av-consent-check') as HTMLInputElement;
    this.fileInput = this.overlay.querySelector('#av-photo-input') as HTMLInputElement;
    this.nameInput = this.overlay.querySelector('#av-display-name') as HTMLInputElement;

    this.buildControls();
    this.bindEvents();
  }

  private ensurePreviewRenderer(): void {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.previewCanvas, antialias: true, alpha: false });
    this.renderer.setSize(220, 260, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xefe8db);

    this.camera = new THREE.PerspectiveCamera(36, 220 / 260, 0.1, 20);
    this.camera.position.set(0, 1.38, 2.75);
    this.camera.lookAt(0, 1.24, 0);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x9b8e7c, 1.0);
    const key = new THREE.DirectionalLight(0xfff4df, 1.5);
    key.position.set(2, 4, 3);
    this.scene.add(hemi, key);

    this.previewRig = createPlayerRig();
    this.scene.add(this.previewRig.root);
  }

  private buildControls(): void {
    const skinRow = this.overlay.querySelector('#av-skin-swatches')!;
    for (const hex of SKIN_TONES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.style.background = hex;
      btn.dataset.val = hex;
      btn.title = hex;
      btn.addEventListener('click', () => {
        this.draft.skinTone = hex;
        this.refreshCroppedFace();
        this.syncPreview();
      });
      skinRow.appendChild(btn);
    }

    const hairRow = this.overlay.querySelector('#av-hair-swatches')!;
    for (const hex of HAIR_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.style.background = hex;
      btn.dataset.val = hex;
      btn.title = hex;
      btn.addEventListener('click', () => {
        this.draft.hairColor = hex;
        this.syncPreview();
      });
      hairRow.appendChild(btn);
    }

    const styleRow = this.overlay.querySelector('#av-hair-styles')!;
    for (const st of HAIR_STYLES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = st.label;
      btn.dataset.val = st.id;
      btn.addEventListener('click', () => {
        this.draft.hairStyle = st.id;
        this.syncPreview();
      });
      styleRow.appendChild(btn);
    }

    const outfitRow = this.overlay.querySelector('#av-outfit-chips')!;
    for (const o of OUTFIT_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = o.label;
      btn.dataset.val = o.id;
      btn.addEventListener('click', () => {
        this.draft.outfitId = o.id;
        this.syncPreview();
      });
      outfitRow.appendChild(btn);
    }
  }

  private bindEvents(): void {
    this.overlay.querySelector('#av-close-btn')!.addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });

    const offX = this.overlay.querySelector('#av-off-x') as HTMLInputElement;
    const offY = this.overlay.querySelector('#av-off-y') as HTMLInputElement;
    const zoom = this.overlay.querySelector('#av-zoom') as HTMLInputElement;
    const onAlign = () => {
      this.draft.alignment = {
        offsetX: parseFloat(offX.value),
        offsetY: parseFloat(offY.value),
        zoom: parseFloat(zoom.value),
      };
      this.refreshCroppedFace();
      this.syncPreview();
    };
    offX.addEventListener('input', onAlign);
    offY.addEventListener('input', onAlign);
    zoom.addEventListener('input', onAlign);

    this.fileInput.addEventListener('change', () => void this.handleFilePicked());

    this.overlay.querySelector('#av-preset-btn')!.addEventListener('click', () => {
      this.uploadedImg = null;
      this.cropBounds = null;
      this.croppedCanvas = null;
      this.localFaceDataUrl = null;
      this.draft = {
        ...this.draft,
        storagePath: null,
        signedFaceUrl: null,
        isPreset: true,
      };
      this.cb.onApplyLocal(this.draft, null);
      this.cb.onSaveServer(this.draft);
      this.statusEl.textContent = 'Preset character active (no photo uploaded).';
      this.cb.onToast('Using preset character!', 'info');
      this.close();
    });

    this.overlay.querySelector('#av-save-btn')!.addEventListener('click', () => void this.handleSave());
    this.overlay.querySelector('#av-delete-btn')!.addEventListener('click', () => this.handleDelete());
  }

  private async handleFilePicked(): Promise<void> {
    const file = this.fileInput.files?.[0];
    if (!file) return;
    if (!this.consentCheck.checked) {
      this.statusEl.textContent = 'Please tick the consent box before uploading your photo.';
      this.fileInput.value = '';
      return;
    }

    this.statusEl.textContent = 'Detecting face landmarks in your browser…';
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not read image file.'));
        img.src = objectUrl;
      });
      this.uploadedImg = img;
      this.cropBounds = await detectFaceBoundsInBrowser(img);
      this.draft.consentAt = new Date().toISOString();
      this.draft.isPreset = false;
      this.refreshCroppedFace();
      this.syncPreview();
      this.statusEl.textContent = this.cropBounds.detectedByMediaPipe
        ? 'Face landmarks detected locally! Adjust alignment & click Save.'
        : 'Offline fallback crop ready — adjust sliders & click Save.';
    } catch (err) {
      this.statusEl.textContent = (err as Error).message;
    } finally {
      // Original photo stays strictly in browser memory and object URL is revoked
      URL.revokeObjectURL(objectUrl);
    }
  }

  private refreshCroppedFace(): void {
    if (!this.uploadedImg || !this.cropBounds) return;
    this.croppedCanvas = renderCroppedFaceTexture(
      this.uploadedImg,
      this.cropBounds,
      this.draft.alignment,
      this.draft.skinTone,
      256
    );
    this.localFaceDataUrl = this.croppedCanvas.toDataURL('image/webp', 0.86);
  }

  private async handleSave(): Promise<void> {
    const hasPhoto = Boolean(this.croppedCanvas);
    if (hasPhoto && !this.consentCheck.checked) {
      this.cb.onToast('Please confirm consent ("only my own face") before saving.', 'warn');
      return;
    }

    let storagePath = this.draft.storagePath;
    if (hasPhoto && this.croppedCanvas && this.cb.isSupabaseOnline()) {
      const uid = this.cb.getUserId();
      if (uid) {
        try {
          this.statusEl.textContent = 'Uploading cropped face texture to private bucket…';
          storagePath = await uploadCroppedFaceTexture(uid, this.croppedCanvas);
        } catch (err) {
          this.cb.onToast((err as Error).message, 'warn');
          return;
        }
      }
    }

    const finalConfig: AvatarConfig = {
      ...this.draft,
      storagePath: storagePath ?? null,
      isPreset: !hasPhoto && !storagePath,
      consentAt: hasPhoto ? this.draft.consentAt ?? new Date().toISOString() : null,
    };
    this.cb.onApplyLocal(finalConfig, this.localFaceDataUrl ?? finalConfig.signedFaceUrl ?? null);
    this.cb.onSaveServer(finalConfig);
    const trimmedName = this.nameInput.value.trim();
    if (trimmedName.length > 0) {
      this.cb.onSaveDisplayName(sanitizeDisplayName(trimmedName));
    }
    this.close();
  }

  private handleDelete(): void {
    this.uploadedImg = null;
    this.cropBounds = null;
    this.croppedCanvas = null;
    this.localFaceDataUrl = null;
    this.fileInput.value = '';
    this.consentCheck.checked = false;
    this.draft = {
      ...DEFAULT_AVATAR_CONFIG,
      alignment: { ...DEFAULT_AVATAR_CONFIG.alignment },
    };
    this.cb.onApplyLocal(this.draft, null);
    this.cb.onDeleteServer();
    this.statusEl.textContent = 'Avatar deleted — reset to default preset.';
    this.syncPreview();
  }

  private syncPreview(): void {
    this.overlay.querySelectorAll<HTMLButtonElement>('#av-skin-swatches .swatch-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.val === this.draft.skinTone);
    });
    this.overlay.querySelectorAll<HTMLButtonElement>('#av-hair-swatches .swatch-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.val === this.draft.hairColor);
    });
    this.overlay.querySelectorAll<HTMLButtonElement>('#av-hair-styles .chip-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.val === this.draft.hairStyle);
    });
    this.overlay.querySelectorAll<HTMLButtonElement>('#av-outfit-chips .chip-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.val === this.draft.outfitId);
    });
    this.previewRig?.applyAppearance(
      this.draft,
      this.localFaceDataUrl ?? this.draft.signedFaceUrl ?? null
    );
  }

  private startLoop(): void {
    let t = 0;
    const tick = () => {
      if (!this.isOpen) return;
      this.rafId = requestAnimationFrame(tick);
      t += 0.016;
      if (this.previewRig && this.renderer && this.scene && this.camera) {
        this.previewRig.root.rotation.y = Math.sin(t * 0.7) * 0.55;
        this.previewRig.updateAnimation('idle', 0.016);
        this.renderer.render(this.scene, this.camera);
      }
    };
    tick();
  }

  open(): void {
    this.ensurePreviewRenderer();
    const current = this.cb.getCurrentConfig();
    this.draft = {
      ...current,
      alignment: { ...current.alignment },
    };
    (this.overlay.querySelector('#av-off-x') as HTMLInputElement).value = String(this.draft.alignment.offsetX);
    (this.overlay.querySelector('#av-off-y') as HTMLInputElement).value = String(this.draft.alignment.offsetY);
    (this.overlay.querySelector('#av-zoom') as HTMLInputElement).value = String(this.draft.alignment.zoom);
    this.nameInput.value = this.cb.getDisplayName();
    this.overlay.classList.remove('hidden');
    this.isOpen = true;
    this.syncPreview();
    this.startLoop();
  }

  close(): void {
    this.isOpen = false;
    cancelAnimationFrame(this.rafId);
    this.overlay.classList.add('hidden');
  }
}
