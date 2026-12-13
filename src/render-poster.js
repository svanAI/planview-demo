// Dedicated still renderer: builds the same procedural tower with no UI, for
// build-time poster capture. It never ships as a buyer surface.
import { parseProjectShell } from '@planview/spec';
import { createProjectScene } from './project-scene.js';

const params = new URLSearchParams(window.location.search);
const slug = params.get('project') || 'srk-river-front';

async function main() {
  const response = await fetch(new URL(`../data/projects/${encodeURIComponent(slug)}/shell.json`, import.meta.url));
  if (!response.ok) throw new Error(`Poster project ${slug} could not load.`);
  const project = parseProjectShell(await response.text());
  const state = {
    project,
    mode: 'building',
    floor: 0,
    flatId: project.tower.flatsPerFloor[0],
    roomId: null,
    sun: 'day',
    opened: true,
    scene: null,
    flatsLoaded: new Map(),
    floorFlats: null,
  };
  const scene = createProjectScene({
    container: document.getElementById('stage'),
    project,
    state,
    onFlatPick: () => {},
  });
  scene.setSun('day');
  scene.setMode('building');
  await new Promise((resolve) => setTimeout(resolve, 900));
  window.__posterScene = scene;
  window.__posterReady = true;
}

main().catch((error) => {
  console.error(error);
  window.__posterError = error.message;
});
