import './style.css';
import { AudioManager } from './audio/AudioManager';
import { GameEngine } from './core/GameEngine';
import { SceneManager } from './scene/SceneManager';

const viewport = document.getElementById('viewport');
const hudLayer = document.getElementById('hud-layer');

if (!viewport || !hudLayer) {
  throw new Error('Root mount containers missing.');
}

const sceneManager = new SceneManager(viewport);
const audioManager = new AudioManager();
const gameEngine = new GameEngine(hudLayer, sceneManager, audioManager);

let lastTime = performance.now();
let elapsed = 0;
let rafId = 0;

function animate(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  elapsed += dt;

  gameEngine.update(dt, elapsed);
  sceneManager.update(dt, elapsed);
  sceneManager.render();

  rafId = window.requestAnimationFrame(animate);
}

rafId = window.requestAnimationFrame(animate);

window.addEventListener('beforeunload', () => {
  window.cancelAnimationFrame(rafId);
  gameEngine.dispose();
  audioManager.dispose();
  sceneManager.dispose();
});
