import { init as initOrszaghazParliament } from './asset_orszaghaz_parliament.js';
import { init as initYuzakuraSakura } from './asset_yuzakura_sakura.js';
import { init as initPelicanCruiser } from './asset_pelican_cruiser.js';
import { init as initSensojiTemple } from './asset_sensoji_temple.js';
import { init as initEmeraldValleyStation } from './asset_emerald_valley_station.js';
import { init as initRomaAeternaColosseum } from './asset_roma_aeterna_colosseum.js';
import { init as initL0Scmaglev } from './asset_l0_scmaglev.js';

/**
 * Ordered registry of all 7 curated Hero Creation adapters matching `world_layout.json`.
 */
export const HERO_ADAPTERS = [
  { id: 'orszaghaz-parliament', init: initOrszaghazParliament },
  { id: 'yuzakura-sakura', init: initYuzakuraSakura },
  { id: 'pelican-cruiser', init: initPelicanCruiser },
  { id: 'sensoji-temple', init: initSensojiTemple },
  { id: 'emerald-valley-station', init: initEmeraldValleyStation },
  { id: 'roma-aeterna-colosseum', init: initRomaAeternaColosseum },
  { id: 'l0-scmaglev', init: initL0Scmaglev }
];

function validateAssetHandle(handle, expectedId) {
  if (!handle || typeof handle !== 'object') {
    throw new Error(`[adapters] Adapter "${expectedId}" returned invalid handle`);
  }
  const required = ['id', 'name', 'group', 'bounds', 'heroCameraAnchor', 'moodPreset', 'update', 'dispose'];
  for (const key of required) {
    if (handle[key] === undefined || handle[key] === null) {
      throw new Error(`[adapters] Adapter "${expectedId}" missing required property "${key}"`);
    }
  }
  if (typeof handle.update !== 'function' || typeof handle.dispose !== 'function') {
    throw new Error(`[adapters] Adapter "${expectedId}" update/dispose must be functions`);
  }
  return handle;
}

/**
 * Initialize all 7 curated hero assets in exact `world_layout.json` order,
 * mount every `asset.group` into `sharedContext.scene`, and return the validated array.
 */
export async function initAllAssets(sharedContext = {}) {
  const handles = [];
  const timings = (typeof window !== 'undefined' && (window.__WORLD_BOOT_TIMINGS__ ||= {})) || {};
  for (const entry of HERO_ADAPTERS) {
    const t0 = performance.now();
    const asset = validateAssetHandle(await entry.init(sharedContext), entry.id);
    timings[`hero:${entry.id}`] = Math.round(performance.now() - t0);
    if (sharedContext?.scene && asset.group && !asset.group.parent) {
      sharedContext.scene.add(asset.group);
    }
    handles.push(asset);
  }
  return handles;
}

export {
  initOrszaghazParliament,
  initYuzakuraSakura,
  initPelicanCruiser,
  initSensojiTemple,
  initEmeraldValleyStation,
  initRomaAeternaColosseum,
  initL0Scmaglev
};
