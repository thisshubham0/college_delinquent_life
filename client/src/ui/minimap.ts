import type { FastTravelPoint, RemotePlayerSnapshot } from '@campus-life/shared';
import type { OsmWorld } from '../scene/osmWorld.js';

export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly radiusMeters = 320;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for minimap');
    this.ctx = ctx;
  }

  render(
    world: OsmWorld,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    fastTravel: readonly FastTravelPoint[],
    friends: readonly RemotePlayerSnapshot[] = []
  ): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = (w * 0.5) / this.radiusMeters;
    const ctx = this.ctx;

    ctx.clearRect(0, 0, w, h);

    // Warm parchment-green Bengaluru background
    ctx.fillStyle = '#dde5d4';
    ctx.fillRect(0, 0, w, h);

    const toMini = (wx: number, wz: number): [number, number] => [
      cx + (wx - playerX) * scale,
      cy + (wz - playerZ) * scale,
    ];

    // Areas (water, parks, campus)
    for (const chunk of world.getLoadedChunks()) {
      for (const area of chunk.data.areas) {
        if (area.kind !== 'water' && area.kind !== 'park' && area.kind !== 'forest' && area.kind !== 'campus') continue;
        const pts = area.pts;
        if (pts.length < 6) continue;
        ctx.beginPath();
        const [sx, sy] = toMini(pts[0], pts[1]);
        ctx.moveTo(sx, sy);
        for (let i = 2; i < pts.length; i += 2) {
          const [px, py] = toMini(pts[i], pts[i + 1]);
          ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle =
          area.kind === 'water'
            ? '#7bb4d4'
            : area.kind === 'campus'
              ? '#c9d6ab'
              : '#9ec289';
        ctx.fill();
      }
    }

    // Roads
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const chunk of world.getLoadedChunks()) {
      for (const road of chunk.data.roads) {
        const pts = road.pts;
        if (pts.length < 4) continue;
        ctx.beginPath();
        const [sx, sy] = toMini(pts[0], pts[1]);
        ctx.moveTo(sx, sy);
        for (let i = 2; i < pts.length; i += 2) {
          const [px, py] = toMini(pts[i], pts[i + 1]);
          ctx.lineTo(px, py);
        }
        const isMajor = road.cls === 'motorway' || road.cls === 'trunk' || road.cls === 'primary';
        ctx.strokeStyle = isMajor ? '#545b63' : road.cls === 'footway' ? '#bfb39e' : '#858b90';
        ctx.lineWidth = Math.max(1.2, road.w * scale * 0.9);
        ctx.stroke();
      }
    }

    // Buildings
    for (const chunk of world.getLoadedChunks()) {
      for (const b of chunk.data.buildings) {
        const pts = b.pts;
        if (pts.length < 6) continue;
        ctx.beginPath();
        const [sx, sy] = toMini(pts[0], pts[1]);
        ctx.moveTo(sx, sy);
        for (let i = 2; i < pts.length; i += 2) {
          const [px, py] = toMini(pts[i], pts[i + 1]);
          ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = b.synthetic
          ? 'rgba(182, 168, 150, 0.72)'
          : b.kind === 'campus'
            ? '#c9724e'
            : '#b9ac99';
        ctx.fill();
      }
    }

    // Fast-travel pins
    const pinColors: Record<FastTravelPoint['id'], string> = {
      college: '#c85a32',
      hostel: '#2e6f56',
      'food-street': '#d4821f',
      'showroom-hub': '#2f6ea6',
    };
    const pinLetters: Record<FastTravelPoint['id'], string> = {
      college: 'C',
      hostel: 'H',
      'food-street': 'F',
      'showroom-hub': 'A',
    };

    for (const ft of fastTravel) {
      let [px, py] = toMini(ft.x, ft.z);
      const dx = px - cx;
      const dy = py - cy;
      const maxEdge = w * 0.43;
      const d = Math.hypot(dx, dy);
      if (d > maxEdge) {
        px = cx + (dx / d) * maxEdge;
        py = cy + (dy / d) * maxEdge;
      }

      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fillStyle = pinColors[ft.id];
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 8.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pinLetters[ft.id], px, py + 0.5);
    }

    // Remote friend markers (clamped to rim if far away)
    for (const friend of friends) {
      let [fx, fy] = toMini(friend.x, friend.z);
      const dx = fx - cx;
      const dy = fy - cy;
      const maxEdge = w * 0.44;
      const d = Math.hypot(dx, dy);
      if (d > maxEdge) {
        fx = cx + (dx / d) * maxEdge;
        fy = cy + (dy / d) * maxEdge;
      }
      ctx.beginPath();
      ctx.arc(fx, fy, 6.2, 0, Math.PI * 2);
      ctx.fillStyle = `#${friend.shirtColor.toString(16).padStart(6, '0')}`;
      ctx.globalAlpha = friend.connected ? 1 : 0.45;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Player direction arrow (yaw=PI faces North -> -Z -> up on minimap)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(Math.sin(playerYaw), -Math.cos(playerYaw)));
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(5.2, 5.5);
    ctx.lineTo(0, 2.8);
    ctx.lineTo(-5.2, 5.5);
    ctx.closePath();
    ctx.fillStyle = '#c85a32';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Subtle border ring + N compass marker
    ctx.strokeStyle = 'rgba(40, 32, 24, 0.24)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);

    ctx.fillStyle = 'rgba(30, 24, 18, 0.72)';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, 11);

    // 100 m scale bar
    const barPx = 100 * scale;
    ctx.fillStyle = 'rgba(30, 24, 18, 0.7)';
    ctx.fillRect(10, h - 12, barPx, 3);
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('100 m', 10, h - 18);
  }
}
