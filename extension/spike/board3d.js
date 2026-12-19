import {applyFlexFinish,saveFlatInstances} from './flexFinish.mjs';
import {mountFlex} from './flexPreview.mjs';
import {createLayerInspection} from './layerInspection.mjs';
import {createSelectionGeometry} from './selectionGeometry.mjs';
import * as THREE from "three";
import { Earcut } from "three/src/extras/Earcut.js";
import {savedZoneBufferGeometry} from "./zoneGeometry.mjs";
import {createSharedGeometryCache} from './sharedGeometry.mjs';
import {createModelTemplateCache} from './modelTemplates.mjs';
import {createSceneResources} from './sceneResources.mjs';
import {createGraphicsHealth} from './graphicsHealth.mjs';
import {createModelGraphBudget,modelDecodeConcurrency,preflightModelGLB} from './modelGraphBudget.mjs';
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";
import {prepareVRMLSource,restoreVRMLNames} from "./vrmlSource.mjs";
import {createBoardLighting,lightingName} from './lighting.mjs';
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import "../design-diff.js";
import "../repo-models.js";
import fzstd from "../vendor/fzstd/fzstd.js";
import padLabels from "../pad-labels.js";
import "../embedded-models.js";
import "../step-decoder.js";
import { parseKicadBoard } from "@spike/boardParser";
import "../layer-colors.js";
import "../file-compatibility.js";
import "../worksheet.js";
import "../pcb-renderer.js";
import "../owned-canvas.js";
import {makeSilkscreen,updateSubstrateMaterials} from "./boardSurface.mjs";
const layerThreeColor = name => Number.parseInt(globalThis.KiCadLayerColors.hexFor(name).slice(1), 16);
import { viewportSceneIdentity } from "@spike/viewportScenePolicy";
import { populationMask, uniqueComponentIndexes } from "./componentState.mjs";
import { footprintProxies } from "./footprintProxies.mjs";
import {createFootprintFocus} from './footprintFocus.mjs';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {createAnchorProjector} from "./projectAnchor.mjs";
import {sourceCopperPlan} from "./copperStack.mjs";
import {createNetInspection} from "./netInspection.mjs";
import {createSelectionAppearance} from "./selectionAppearance.mjs";
import {renderNetMotion} from './renderQuality.mjs';
import { createExplodeView } from './explodeView.mjs';
import { selectionMatcher, selectionNetNames, pickSavedGeometry, selectionGesture, holdGesture } from "./selectionState.mjs";
import { sphereFitDistance,boxFitDistance } from "./fitPolicy.mjs";
import { qualityName, qualityViewport, graphicsProfile, boardOcclusion, boardClipRange, configureOcclusionDepth, studioMaterials, padHasMaskOpening, physicalColors, copperDepthPolicy, copperCapMaterials, configureCopperDepth, createLinearCopperMaterials, registerCopperDepthPrecision } from "./renderQuality.mjs";
import { createResultOverlay } from "./result3d.js";
import { createSourceZoneIndex,drillLoopInsideBoard,boardRimGeometry,extrudeBoardSubstrate } from "./sourceGeometry.mjs";
import { padSourceDetails } from "./padGeometry.mjs";
import {sourceSelectionRecords} from './sourceSelection.mjs';
import {drillWallGeometry,copperStrokeBatches,smoothPadOutline,smoothDrillOutline,outerCopperPlacement,zoneSurfaceZ,substrateEnvelope,refineCopperTracks} from './copperGeometry.mjs';
import {createProbeRegistry,createSharedProbeViewport} from './probeViewport.mjs';
import {createTerminalAnnotations,createTerminalLabelController} from './terminalLabels.mjs';
import { MeasurementSession,distanceLabel,snapProjectedEdges } from "./measurement3d.mjs";
import {projectionCamera,resizeProjection,fitProjection,zoomCameraAt} from "./cameraProjection.mjs";
import {createRouteBarrels} from "./dcCopperViewport.mjs";
import {createDCCopperViewport,dcBoardLayerZ,dcBoardLayerOverlay} from "./dcCopperViewport.mjs";
import {mountCompactToolbar} from "./toolbarLayout.mjs";
import { boardViewPresets,boardViewPreset } from "./viewPresets.mjs";
export { mountResultScene } from "./result3d.js";

const STYLE = `
.explode-control{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-size:11px}.explode-control input{width:90px;min-width:60px;accent-color:#68b6ec}.explode-control output{min-width:32px;font-variant-numeric:tabular-nums}.explode-control[hidden]{display:none}
.bar .secondary-tools{display:contents}.bar button[hidden],.bar .secondary-tools[hidden]{display:none}
:host([data-compact="true"]) .bar{position:relative;z-index:8;gap:3px;padding-inline:6px}
:host([data-compact="true"]) .bar .title,:host([data-compact="true"]) .bar .detail,:host([data-compact="true"]) .bar .divider{display:none}
:host([data-compact="true"]) .bar .secondary-tools:not([hidden]){position:absolute;top:calc(100% + 3px);right:6px;width:min(260px,calc(100% - 12px));max-height:min(320px,calc(100vh - 70px));overflow:auto;display:flex;flex-direction:column;align-items:stretch;gap:5px;padding:8px;background:var(--menu);border:1px solid var(--border);border-radius:7px;box-shadow:0 8px 24px #0005}
:host([data-compact="true"]) .bar .secondary-tools button{justify-content:flex-start;background:var(--button);border-color:var(--button-border)}
:host([data-compact="true"]) .bar .secondary-tools .explode-control{display:flex;min-height:34px;justify-content:space-between;width:100%}
:host([data-compact="true"]) .bar .secondary-tools .explode-control input{min-width:50px;flex:1}

  :host{display:block;width:100%;height:100%;font:12px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;
    --ink:#eaedf1;--surface:#181a1d;--bar:#202327;--border:#363b42;--accent:#79d7c0;
    --muted:#9da5b0;--button:#282c31;--button-border:#363b42;--button-ink:#eaedf1;
    --hint:#202327eb;--panel:#202327f5;--menu:#282c31;--notice:#202327;color:var(--ink)}
  :host([data-theme="light"]){--ink:#1b222c;--surface:#eef1f5;--bar:#ffffff;--border:#d4dae2;
    --accent:#2a7b68;--muted:#5a6573;--button:#eceff3;--button-border:#d4dae2;--button-ink:#1b222c;
    --hint:#ffffffed;--panel:#fffffff5;--menu:#ffffff;--notice:#ffffff}
  *{box-sizing:border-box}.shell{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;background:var(--surface)}
  .bar{display:flex;align-items:center;gap:6px;min-height:40px;padding:5px 10px;background:var(--bar);border-bottom:1px solid var(--border);flex-wrap:nowrap;flex-shrink:0;min-width:0}
  .title{font-size:10px;font-weight:650;letter-spacing:.07em;color:var(--muted);white-space:nowrap}.detail{font-size:11px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}.spacer{flex:1;min-width:0}
  button,select{background:var(--button);border:1px solid var(--button-border);color:var(--button-ink);padding:4px 8px;border-radius:5px;font:500 11px/1.4 system-ui;min-height:28px;cursor:pointer;flex-shrink:0}
  button:hover,select:hover{border-color:var(--accent)}button:focus-visible,select:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  .bar button{display:inline-flex;align-items:center;justify-content:center;gap:5px;background:transparent;border-color:transparent}.bar button:hover,.bar button[aria-expanded=true]{background:var(--button);border-color:var(--button-border)}.bar svg{width:15px;height:15px;flex-shrink:0}.view-select{max-width:105px;background:transparent}.bar .divider{width:1px;height:18px;background:var(--border);flex-shrink:0}
  label{display:flex;align-items:center;gap:7px;white-space:nowrap;color:var(--muted);font-size:11px}input{accent-color:var(--accent)}.visibility-options{position:absolute;right:10px;top:10px;z-index:6;width:min(260px,calc(100% - 20px));max-height:calc(100% - 20px);overflow:auto;padding:12px;background:var(--menu);border:1px solid var(--border);border-radius:8px;box-shadow:0 8px 24px #0004;display:grid;gap:12px}.visibility-options[hidden]{display:none}.visibility-options fieldset{min-width:0;margin:0;padding:0;border:0;display:grid;gap:9px}.visibility-options fieldset+fieldset{border-top:1px solid var(--border);padding-top:12px}.visibility-options legend{padding:0 0 8px;color:var(--muted);font-size:10px;font-weight:650;letter-spacing:.06em;text-transform:uppercase}.visibility-options select{min-width:0;width:130px;margin-left:auto}.visibility-options input{width:16px;height:16px;margin:0}.display-heading{display:flex;align-items:center;justify-content:space-between;font-weight:600}.display-heading button{min-height:24px;padding:1px 6px}.quality-help{margin:0;color:var(--muted);font-size:10px;line-height:1.5}
  .stage{position:relative;flex:1;min-height:0;overflow:hidden}.canvas{position:absolute;inset:0}.canvas canvas{display:block;width:100%;height:100%}
  .status-dock{display:flex;flex-direction:column;flex-shrink:0}.status-dock[hidden]{display:none}
  .hint{display:flex;align-items:center;gap:8px;padding:4px 10px;color:var(--muted);background:var(--bar);font-size:10.5px;border-top:1px solid var(--border);flex-shrink:0;min-height:24px}
  .hint-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .hint-toggle{margin-left:auto;min-height:20px;height:20px;padding:0 6px;font-size:10px;line-height:1;background:transparent;border:1px solid transparent;color:var(--muted);border-radius:4px;flex-shrink:0}
  .hint-toggle:hover{background:var(--button);border-color:var(--border);color:var(--ink)}
  .status-restore-pill{position:absolute;left:10px;bottom:8px;z-index:5;min-height:22px;height:22px;padding:0 8px;font-size:10px;border-radius:999px;background:var(--panel);border:1px solid var(--border);color:var(--muted);box-shadow:0 3px 10px #0004;opacity:.88}
  .status-restore-pill:hover{opacity:1;color:var(--ink);border-color:var(--accent)}
  .status-restore-pill[hidden]{display:none}
  .inspector{position:absolute;right:12px;bottom:12px;width:min(280px,45%);max-height:50%;overflow:auto;background:var(--panel);border:1px solid var(--border);border-radius:7px;padding:10px;box-shadow:0 8px 28px #0005}
  .inspector[hidden],.menu[hidden]{display:none}.inspector h2{font-size:13px;margin:0 0 6px;color:var(--accent)}.inspector dl{display:grid;grid-template-columns:auto 1fr;gap:3px 8px;margin:0}.inspector dt{color:var(--muted)}.inspector dd{margin:0;overflow-wrap:anywhere}
  .menu{position:absolute;z-index:4;display:grid;gap:3px;padding:5px;border:1px solid var(--border);border-radius:5px;background:var(--menu);box-shadow:0 7px 25px #0005}
  .notice{padding:3px 9px;background:var(--notice);color:var(--muted);font-size:10px;border-top:1px solid var(--border);flex-shrink:0}.notice details{display:inline;margin-left:8px}.notice summary{display:inline;cursor:pointer;color:var(--accent)}.notice details[open]{display:block;margin:6px 0 0}.notice ul{max-height:120px;overflow:auto;margin:6px 0;padding-left:16px;line-height:1.6}.quality-notice{position:absolute;left:12px;right:12px;top:10px;z-index:7;padding:10px 12px;border:1px solid #bf725c;border-radius:7px;background:var(--panel);color:var(--ink);font-size:12px;max-width:560px}.quality-notice[hidden]{display:none}.quality-notice button{margin:6px 0 0 8px}
  button[aria-pressed=true]{border-color:var(--accent);color:var(--accent)}.measurement-panel{position:absolute;bottom:10px;left:10px;z-index:5;width:min(350px,calc(100% - 20px));padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--panel);box-shadow:0 4px 18px #0003;display:grid;gap:6px}.measurement-panel[hidden],.measurement-label[hidden]{display:none}.measurement-heading{display:flex;align-items:center;gap:6px}.measurement-heading strong{font-size:12px;margin-right:auto}.measurement-panel output{font:600 18px/1.3 system-ui;color:var(--ink);font-variant-numeric:tabular-nums}.measurement-panel small{color:var(--muted);font-size:10px}.measurement-panel .measurement-tools{display:flex;align-items:center;gap:6px}.measurement-panel .measurement-tools select{min-width:0;flex:1}.measurement-panel p{margin:0;color:var(--muted);font-size:11px}.measurement-label{position:absolute;z-index:4;pointer-events:none;padding:4px 7px;border:1px solid #c5a35f;border-radius:5px;background:var(--panel);color:var(--ink);font:600 12px/1.4 system-ui;white-space:nowrap;box-shadow:0 2px 8px #0004}:host([data-measuring=true]) .hint{display:none}
  :host([data-measuring=true]) .canvas canvas{cursor:crosshair}
  .snap-target{position:absolute;z-index:5;pointer-events:none;width:16px;height:16px;transform:translate(-50%,-50%);border:2px solid #65e6ff;border-radius:50%;box-shadow:0 0 0 1px #15202a}
  .snap-target[data-kind="surface"]{width:9px;height:9px;border-color:#ffdc88}
  .trace-snap-hud{position:absolute;z-index:6;pointer-events:none;padding:6px 9px;border:1px solid rgba(101,230,255,.55);border-radius:6px;background:rgba(15,21,30,.92);color:#eef4ff;font:500 11px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:nowrap;box-shadow:0 6px 20px #0006;backdrop-filter:blur(6px)}
  .trace-snap-hud[hidden],.trace-plot-pill[hidden]{display:none}
  .trace-snap-hud strong{display:block;font-size:11px;color:#7de6ff;margin-bottom:2px}
  .trace-snap-hud .snap-row{display:flex;gap:12px;justify-content:space-between}
  .trace-snap-hud .snap-muted{color:#9eb2c8}
  .trace-plot-pill{position:absolute;right:12px;bottom:12px;z-index:5;display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;border:1px solid var(--border);background:var(--panel);color:var(--ink);font:600 11px/1.2 system-ui;cursor:pointer;box-shadow:0 4px 14px #0005}
  .trace-plot-pill[aria-pressed=true]{border-color:var(--accent);color:var(--accent);background:rgba(20,38,48,.92)}
  .snap-target[data-kind="mesh vertex"]{border-radius:2px}
  .snap-target[hidden]{display:none}
  @media(max-width:700px){.detail{display:none}.bar{gap:4px;padding-inline:6px}.hint{display:none}.inspector{width:min(260px,65%)}}@media(max-width:380px){.title{display:none}.bar{gap:2px}.bar button{padding-inline:5px}.view-select{max-width:90px}}
  @media(pointer:fine){.bar{min-height:34px;padding-block:2px;gap:4px}.bar > :is(button,select){min-height:26px;padding-block:2px}}
  @media(pointer:coarse){button,select{min-height:40px}.bar{min-height:50px}.visibility-options label{min-height:32px}}
`;

// The scene filter changes visibility only; saved geometry and cameras stay intact.
export function objectVisibilityPolicy(input = {}) {
  const supportedTypes = ['arcs','pads','vias','tracks','fills','polygons','bodies','silkscreen'];
  const hiddenTypes = [...new Set((Array.isArray(input.hiddenTypes)?input.hiddenTypes:[]).filter(type=>typeof type==='string'&&type.length<=40).slice(0,64))];
  const side = ['top','bottom'].includes(input.side)?input.side:'all';
  const mounting = ['smd','tht','none'].includes(input.mounting)?input.mounting:'all';
  const mountingVisible=type=>mounting==='all'||(mounting!=='none'&&(type===mounting||type==='mixed'));
  return {hiddenTypes,side,mounting,mountingVisible,supportedTypes,unsupportedTypes:hiddenTypes.filter(type=>!supportedTypes.includes(type)),
    visible(type,layer,footprintMounting){return !hiddenTypes.includes(type)&&!(side==='top'&&layer?.startsWith('B.'))&&!(side==='bottom'&&layer?.startsWith('F.'))&&(footprintMounting===undefined||mountingVisible(footprintMounting));}};
}

function pathFor(points, transform) {
  const path = new THREE.Path();
  points.forEach((point, index) => {
    const [x, y] = transform(point);
    if (index === 0) path.moveTo(x, y); else path.lineTo(x, y);
  });
  return path;
}

function boardShape(board, transform) {
  const loops = board.outlineLoops?.filter((loop) => loop.length >= 3) || [];
  const outer = loops[0] || [
    [board.bounds.minX, board.bounds.minY], [board.bounds.maxX, board.bounds.minY],
    [board.bounds.maxX, board.bounds.maxY], [board.bounds.minX, board.bounds.maxY]
  ];
  const shape = new THREE.Shape();
  pathFor(outer, transform).getPoints().forEach((point, index) => {
    if (index === 0) shape.moveTo(point.x, point.y); else shape.lineTo(point.x, point.y);
  });
  for (const loop of loops.slice(1)) shape.holes.push(pathFor(loop, transform));
  return shape;
}

function makeInstanced(group, geometry, material, records, place, identity) {
  if (!records.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, records.length);
  const object = new THREE.Object3D();
  records.forEach((item, index) => {
    place(object, item, index);
    object.updateMatrix();
    mesh.setMatrixAt(index, object.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.userData.records = records;
  mesh.userData.identity = identity;
  group.add(mesh);
  return mesh;
}

export function mechanicalCaptureFrame(bounds,camera,width,height,origin={x:0,y:0}) {
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){const point=new THREE.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);minX=Math.min(minX,point.x);maxX=Math.max(maxX,point.x);minY=Math.min(minY,point.y);maxY=Math.max(maxY,point.y);}
  const nativeWidth=Math.max(1,width),nativeHeight=Math.max(1,height),scale=Math.min(1,1800/nativeWidth,1800/nativeHeight),pixelWidth=Math.max(1,Math.floor(nativeWidth*scale)),pixelHeight=Math.max(1,Math.floor(nativeHeight*scale)),aspect=pixelWidth/pixelHeight;
  const worldHeight=Math.max((maxY-minY)/.9,(maxX-minX)/aspect/.9,.01),worldWidth=worldHeight*aspect,center=bounds.getCenter(new THREE.Vector3());
  return {width:pixelWidth,height:pixelHeight,worldWidth,worldHeight,bounds:{x:origin.x+center.x-worldWidth/2,y:origin.y-center.y-worldHeight/2,width:worldWidth,height:worldHeight}};
}

export function mountBoard3D(container, source, options = {}) {
  options ||= {};
  const mechanical = options.mechanical === true;
  const captureAbort = new AbortController();
  const initialDark = mechanical ? options.dark === true : options.dark !== false;
  const sourceAST=globalThis.KiCadDesignDiff.parse(source,{compactCopper:true}),savedZones=createSourceZoneIndex(sourceAST),zoneSourceStats=savedZones.stats();
  const board = parseKicadBoard(source,sourceAST,{zonePoints:false});
  const pcbRenderer=globalThis.KiCadPCBRenderer;
  const sourceRecords=sourceSelectionRecords(sourceAST,board,pcbRenderer?.firstCopperPadNumber,pcbRenderer?.footprintMounting);board.components=sourceRecords.components;
  const padDetails=padSourceDetails(sourceAST),nativePads=sourceRecords.pads.map(pad=>({...pad,...padDetails.get(pad.uuid||pad.id)}));board.pads=nativePads;
  const geometryDiagnostics=[],zoneBuffers=[];
  if (!board?.bounds || !Number.isFinite(board.width) || !Number.isFinite(board.height)) {
    throw new Error("SPIKE could not parse this PCB layout.");
  }
  const host = document.createElement("div");
  host.dataset.theme = initialDark ? "dark" : "light";
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style"); style.textContent = STYLE;
  const shell = document.createElement("div"); shell.className = "shell";
  const bar = document.createElement("div"); bar.className = "bar"; bar.setAttribute("part", "drawing-toolbar");
  const stage = document.createElement("div"); stage.className = "stage";
  const canvasHost = document.createElement("div"); canvasHost.className = "canvas";
  const statusDock = document.createElement("div"); statusDock.className = "status-dock";
  const hint = document.createElement("div"); hint.className = "hint";
  const hintText = document.createElement("span"); hintText.className = "hint-text";
  const defaultHintText = "Drag to orbit · right-drag to pan · wheel to zoom · click to inspect";
  hintText.textContent = defaultHintText;
  const hintToggle = document.createElement("button"); hintToggle.type = "button"; hintToggle.className = "hint-toggle";
  hintToggle.textContent = "Hide ▾"; hintToggle.title = "Hide bottom status bar and rendering notes";
  hint.append(hintText, hintToggle);
  const statusRestorePill = document.createElement("button"); statusRestorePill.type = "button"; statusRestorePill.className = "status-restore-pill";
  statusRestorePill.textContent = "Status ▴"; statusRestorePill.title = "Show bottom status bar"; statusRestorePill.hidden = true;
  const inspector = document.createElement("div"); inspector.className = "inspector"; inspector.hidden = true;
  const menu = document.createElement("div"); menu.className = "menu"; menu.hidden = true;
  const notice = document.createElement("div"); notice.className = "notice";
  notice.textContent = "Material preview · mask openings follow saved pad layer flags · footprint stand-ins where linked models are unavailable.";
  const qualityNotice=document.createElement('div');qualityNotice.className='quality-notice';qualityNotice.hidden=true;qualityNotice.setAttribute('role','status');stage.append(qualityNotice, statusRestorePill);
  statusDock.append(hint, notice);
  stage.append(canvasHost, inspector, menu); shell.append(bar, stage, statusDock); shadow.append(style, shell); container.append(host);
  const statusHiddenKey = 'pocket-kivi:3d-status-hidden:v1';
  let lastSelectionHint = '', lastProbeHint = '';
  function updateContextHint(){
    const text = lastProbeHint || lastSelectionHint || defaultHintText;
    if(hintText.textContent !== text){ hintText.textContent = text; hintText.title = text; }
  }
  function setStatusHidden(hidden, persist = true){
    const hide = Boolean(hidden);
    statusDock.hidden = hide;
    statusRestorePill.hidden = !hide;
    if(hide && typeof diagDetails !== 'undefined') diagDetails.open = false;
    if(persist){ try{ localStorage.setItem(statusHiddenKey, hide ? '1' : '0'); }catch{} }
    if(typeof resize === 'function') requestAnimationFrame(()=>{ if(active) resize(); });
  }
  hintToggle.addEventListener('click', ()=>setStatusHidden(true, true));
  statusRestorePill.addEventListener('click', ()=>setStatusHidden(false, true));
  try{ if(localStorage.getItem(statusHiddenKey) === '1'){ statusDock.hidden = true; statusRestorePill.hidden = false; } }catch{}

  const title = document.createElement("strong"); title.className = "title"; title.textContent = "3D VIEW";
  const detail = document.createElement("span"); detail.className = "detail";
  detail.textContent = `${board.width.toFixed(1)} × ${board.height.toFixed(1)} mm · ${board.components.length} parts · ${board.tracks.length} tracks`;
  const spacer = document.createElement("span"); spacer.className = "spacer";
  function action(label, handler, path, tooltip=label) {
    const button = document.createElement("button"); button.type = "button"; button.title=tooltip;button.setAttribute('aria-label',tooltip);
    if(path){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),shape=document.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.6');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');shape.setAttribute('d',path);svg.append(shape);button.append(svg);}
    const caption=document.createElement('span');caption.textContent=label;button.append(caption);
    button.addEventListener("click",()=>{handler();invalidate();}); bar.append(button); return button;
  }
  const visibilityOptions=document.createElement('section');visibilityOptions.className='visibility-options';visibilityOptions.id='display-options';visibilityOptions.hidden=true;visibilityOptions.setAttribute('aria-label','3D display settings');stage.append(visibilityOptions);
  const displayHeading=document.createElement('div');displayHeading.className='display-heading';displayHeading.append(document.createTextNode('Display'));
  const displayClose=document.createElement('button');displayClose.type='button';displayClose.textContent='×';displayClose.title='Close display settings';displayClose.setAttribute('aria-label','Close display settings');displayClose.onclick=()=>setDisplayOpen(false,true);displayHeading.append(displayClose);
  const renderingOptions=document.createElement('fieldset'),renderingLegend=document.createElement('legend');renderingLegend.textContent='Rendering';renderingOptions.append(renderingLegend);
  const layerOptions=document.createElement('fieldset'),layerLegend=document.createElement('legend');layerLegend.textContent='Visible geometry';layerOptions.append(layerLegend);visibilityOptions.append(displayHeading,renderingOptions,layerOptions);
  function setDisplayOpen(open,restoreFocus=false){visibilityOptions.hidden=!open;displayButton.setAttribute('aria-expanded',String(open));if(restoreFocus)(compactToolbar.compact?moreButton:displayButton).focus();}
  function toggle(label, initial, handler) {
    const wrapper = document.createElement("label"), input = document.createElement("input");
    input.type = "checkbox"; input.checked = initial; input.addEventListener("change", () => {handler(input.checked);invalidate();});
    wrapper.append(input, document.createTextNode(label)); layerOptions.append(wrapper); return input;
  }
  bar.append(title, detail, spacer);
  const qualityKey='pocket-kivi:3d-quality:v1';let initialQuality='balanced',savedQuality=false;
  try{const saved=localStorage.getItem(qualityKey);if(['low','balanced','sharp','high'].includes(saved)){initialQuality=saved;savedQuality=true;}}catch{}
  if(options.quality)initialQuality=qualityName(options.quality);
  const qualityLabel=document.createElement('label');qualityLabel.className='quality-label';const qualityCaption=document.createElement('span');qualityCaption.textContent='Quality';
  const qualitySelect=document.createElement('select');qualitySelect.setAttribute('aria-label','3D rendering quality');qualitySelect.title='Sharp: higher-resolution antialiased edges without ambient occlusion. High: Studio ambient occlusion. Balanced: responsive native antialiasing. Low: reduced memory.';
  for(const [value,label]of [['low','Low'],['balanced','Balanced'],['sharp','Sharp · edges'],['high','High · AO']]){const option=document.createElement('option');option.value=value;option.textContent=label;qualitySelect.append(option);}qualitySelect.value=initialQuality;qualityLabel.append(qualityCaption,qualitySelect);

  const lightingKey='pocket-kivi:3d-lighting:v1';let lighting='studio';
  try{lighting=lightingName(localStorage.getItem(lightingKey));}catch{}
  if(mechanical)lighting='universal';
  if(options.lighting!==undefined)lighting=lightingName(options.lighting);
  const lightingLabel=document.createElement('label');lightingLabel.className='quality-label';const lightingCaption=document.createElement('span');lightingCaption.textContent='Lighting';
  const lightingSelect=document.createElement('select');lightingSelect.setAttribute('aria-label','3D lighting');lightingSelect.title='Universal: even neutral lighting on all sides, without shadows or ambient occlusion. Studio: directional depth and reflections.';
  for(const [value,label]of [['studio','Studio'],['universal','Universal']]){const option=document.createElement('option');option.value=value;option.textContent=label;lightingSelect.append(option);}lightingSelect.value=lighting;lightingLabel.append(lightingCaption,lightingSelect);

  const centerX = (board.bounds.minX + board.bounds.maxX) / 2;
  const centerY = (board.bounds.minY + board.bounds.maxY) / 2;
  const world = ([x, y]) => [x - centerX, centerY - y];
  const localPadPoint=([x,y])=>[x,-y];
  const sharedPadGeometry=createSharedGeometryCache();
  const padExtrusion=(outline,thickness)=>sharedPadGeometry.get(
    JSON.stringify([outline.outline,outline.drill||null,thickness]),
    ()=>new THREE.ExtrudeGeometry(padShape(outline),{depth:thickness,bevelEnabled:false,curveSegments:8})
  );
  const padShape=outline=>{const shape=new THREE.Shape();pathFor(outline.outline,localPadPoint).getPoints().forEach((point,index)=>index?shape.lineTo(point.x,point.y):shape.moveTo(point.x,point.y));if(outline.drill)shape.holes.push(pathFor(outline.drill,localPadPoint));return shape;};
  const width = Math.max(1, board.width), height = Math.max(1, board.height), extent = Math.max(width, height);
  const thickness = board.stackup?.filter((layer) => Number.isFinite(layer.thickness))
    .reduce((sum, layer) => sum + layer.thickness, 0) || 1.6;
  const top = thickness / 2, bottom = -top;
  const viaLayers=mechanical?null:globalThis.KiCadPCBRenderer.viaCopperLayers(sourceAST,board.layers);
  const copperPlan=sourceCopperPlan(board,sourceAST,thickness,viaLayers);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(initialDark ? 0x151820 : mechanical ? 0xffffff : 0xe7ebf1);
  let camera = new THREE.PerspectiveCamera(45, 1, 0.1, Math.max(3000, extent * 30));
  // OrbitControls captures its up basis at construction. Use the board's
  // thickness axis consistently for orbiting and all fitted camera presets.
  camera.up.set(0,0,1);
  const renderer = new THREE.WebGLRenderer({ antialias: false, logarithmicDepthBuffer: true, alpha: false, powerPreference: "high-performance" });
  registerCopperDepthPrecision(renderer,scene);
  const gl=renderer.getContext(),graphics=graphicsProfile({maxTextureSize:renderer.capabilities.maxTextureSize,maxRenderbufferSize:gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),deviceMemory:globalThis.navigator?.deviceMemory,hardwareConcurrency:globalThis.navigator?.hardwareConcurrency,floatTargets:renderer.extensions.has('EXT_color_buffer_float'),android:/Android/i.test(globalThis.navigator?.userAgent||'')});
  const zoneBudget=(graphics.constrained?32:64)*1024*1024;
  const zoneStats={budgetBytes:zoneBudget,retainedBytes:0,renderedContours:0,vertices:0,rejected:0};
  const graphicsHealth=createGraphicsHealth(gl);
  const modelResources=createSceneResources({onChange:graphicsHealth.invalidate});
  const modelGeometryBudget=(graphics.constrained?32:graphics.premium?96:64)*1024*1024;
  const modelTextureBudget=(graphics.constrained?16:graphics.premium?64:32)*1024*1024;
  const modelGraph=createModelGraphBudget(graphics.constrained?8192:32768);
  const decodeConcurrency=modelDecodeConcurrency(graphics.constrained,board.components.length);
  if(!savedQuality&&!options.quality)initialQuality=graphics.defaultQuality;
  let active=true,frame=0,contextLost=false,renderCount=0,pipeline=null,quality=initialQuality,shaderFailure=false;
  function invalidate(){if(!active||contextLost||frame)return;frame=requestAnimationFrame(drawFrame);}
  function graphicsNotice(message,retry=false){qualityNotice.replaceChildren(document.createTextNode(message));qualityNotice.hidden=false;
    const close=document.createElement('button');close.type='button';close.textContent='Dismiss';close.onclick=()=>{qualityNotice.hidden=true;};qualityNotice.append(close);
    if(retry){const button=document.createElement('button');button.type='button';button.textContent='Retry graphics';button.onclick=()=>renderer.forceContextRestore();qualityNotice.append(button);}
  }
  function disposePipeline(){if(!pipeline)return;for(const pass of pipeline.passes){pass.dispose?.();if(pass instanceof GTAOPass){pass.gtaoMaterial.dispose();pass.blendMaterial.dispose();pass.depthTexture?.dispose();}}pipeline.composer.dispose();pipeline=null;}
  function createPipeline(){
    disposePipeline();graphicsHealth.invalidate();if(quality==='low')return;
    const enhanced=quality==='high',floatTargets=renderer.extensions.has('EXT_color_buffer_float');
    if(enhanced&&!floatTargets)throw Error('Floating-point render targets are unavailable.');
    const target=new THREE.WebGLRenderTarget(1,1,{type:floatTargets?THREE.HalfFloatType:THREE.UnsignedByteType,depthBuffer:true,stencilBuffer:false,samples:0});
    const composer=new EffectComposer(renderer,target),passes=[];pipeline={composer,passes};
    const base=new RenderPass(scene,camera);passes.push(base);
    if(enhanced){const ao=new GTAOPass(scene,camera,1,1,undefined,boardOcclusion(thickness));
      configureOcclusionDepth(ao.normalMaterial);
      ao.enabled=lighting!=='universal';ao.blendIntensity=.65;ao.updatePdMaterial({radius:4,rings:2,samples:12});
      const inheritedVisibility=ao.overrideVisibility.bind(ao);ao.overrideVisibility=()=>{inheritedVisibility();scene.traverse(object=>{const materials=Array.isArray(object.material)?object.material:[object.material];if(materials.some(material=>material&&(material.transparent||material.depthTest===false)))object.visible=false;});};
      passes.push(ao);
    }
    const output=new OutputPass(),smaa=new SMAAPass(1,1);
    for(const texture of [smaa.areaTexture,smaa.searchTexture])texture.image?.addEventListener?.('load',()=>{graphicsHealth.invalidate();invalidate();},{once:true});
    passes.push(output,smaa);for(const pass of passes)composer.addPass(pass);
  }
  function fallbackQuality(message){disposePipeline();quality='balanced';qualitySelect.value=quality;host.dataset.quality=quality;shaderFailure=false;lightingRig.set(lighting,quality);renderer.setRenderTarget(null);graphicsNotice(message);sizeViewport();}
  function applyQuality(value,persist=true){quality=qualityName(value);qualitySelect.value=quality;host.dataset.quality=quality;qualityNotice.hidden=true;shaderFailure=false;
    if(persist)try{localStorage.setItem(qualityKey,quality);}catch{}
    lightingRig.set(lighting,quality);
    try{createPipeline();}catch{fallbackQuality('The selected rendering quality is unavailable on this graphics device. Balanced rendering is active.');}
    sizeViewport();invalidate();return quality;
  }
  qualitySelect.onchange=()=>applyQuality(qualitySelect.value);
  renderer.debug.onShaderError=()=>{shaderFailure=true;};
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  // Two bounded, cached maps add contact/depth cues without redrawing shadow
  // geometry every orbit frame. Geometry/visibility changes invalidate them.
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  // A small, generated neutral studio supplies reflections to metallic STEP /
  // glTF materials. No network environment map or model-material rewrite.
  function createEnvironment(){if(!renderer.extensions.has('EXT_color_buffer_float'))return null;let room,generator;try{room=new RoomEnvironment();generator=new THREE.PMREMGenerator(renderer);return generator.fromScene(room,.04,.1,100);}catch{graphicsNotice('Studio reflections are unavailable on this graphics device. Direct lighting remains active.');return null;}finally{room?.dispose();generator?.dispose();}}
  let environment=createEnvironment();
  scene.environment = environment?.texture||null; scene.environmentIntensity = .65;
  canvasHost.append(renderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement);
  const wheelZoom=globalThis.KiCadOwnedCanvas.createWheelZoom();
  let userAdjustedCamera = false,cameraMoving=false,cameraSettling=false,motionSettleTimer=null,applyingWheelZoom=false,wheelPreview=false,fullPixelRatio=1;
  function settleCamera(delay){
    cameraSettling=true;clearTimeout(motionSettleTimer);
    motionSettleTimer=setTimeout(()=>{motionSettleTimer=null;cameraSettling=false;wheelPreview=false;invalidate();},delay);
  }
  const cameraInteraction = () => { wheelZoom.clear();wheelPreview=false;userAdjustedCamera=true;cameraMoving=true;cachedCanvasRect=renderer.domElement.getBoundingClientRect();clearTimeout(motionSettleTimer);motionSettleTimer=null;invalidate(); };
  const cameraInteractionEnd = () => { cameraMoving=false;settleCamera(120);invalidate(); };
  const onControlsChange = () => {
    if(applyingWheelZoom)return;
    if(!cameraMoving&&userAdjustedCamera)settleCamera(180);
    invalidate();
  };
  controls.addEventListener("start", cameraInteraction);
  controls.addEventListener("end", cameraInteractionEnd);
  controls.addEventListener('change',onControlsChange);
  controls.enableDamping = false; controls.screenSpacePanning = true;
  controls.minDistance = .1; controls.maxDistance = extent * 8;
  const lightingRig=createBoardLighting(THREE,{scene,renderer,extent});
  function applyLighting(value,persist=true){graphicsHealth.invalidate();lighting=lightingName(value);lightingSelect.value=lighting;host.dataset.lighting=lighting;const state=lightingRig.set(lighting,quality);
    for(const pass of pipeline?.passes||[])if(pass instanceof GTAOPass)pass.enabled=state.occlusion;
    if(persist)try{localStorage.setItem(lightingKey,lighting);}catch{}
    invalidate();return state;
  }
  lightingSelect.onchange=()=>applyLighting(lightingSelect.value);
  applyLighting(lighting,false);
  const boardGroup = new THREE.Group(); scene.add(boardGroup);
  const probeCopperMaterials=createLinearCopperMaterials();
  const probeRegistry=createProbeRegistry(2),probeMaterials=new WeakMap(),probeInstanceColors=new WeakMap();
  function rememberProbeResources(group){group.traverse(object=>{if(object.material&&!probeMaterials.has(object))probeMaterials.set(object,object.material);if(object.isInstancedMesh&&!probeInstanceColors.has(object))probeInstanceColors.set(object,object.instanceColor);});}
  const copperGroups = new Map(), pickables = [];
  const explode=createExplodeView(THREE,copperPlan),viaExplode=[],layerInspection=createLayerInspection(copperPlan.layers.map(layer=>layer.name));
  let objectVisibility=objectVisibilityPolicy();
  const visibilityRecords=[],measurementCategories=new WeakMap();
  const visibilityRecord=(mesh,type,layer,mounting)=>{visibilityRecords.push({mesh,type,layer,mounting});measurementCategories.set(mesh,type==='arcs'?'tracks':type);mesh.visible=!mechanical&&objectVisibility.visible(type,layer,mounting);return mesh;};
  const padMountingVisible=pad=>objectVisibility.mountingVisible(pad.footprintMounting);
  const silkMountingVisible=primitive=>!(layerInspection.board()&&primitive.property)&&(primitive.footprintMounting===undefined||objectVisibility.mountingVisible(primitive.footprintMounting));
  const arcIds=new Set(sourceAST.filter(node=>Array.isArray(node)&&node[0]==='arc').map(node=>{const id=node.find(value=>Array.isArray(value)&&['uuid','tstamp'].includes(value[0]))?.[1];return typeof id==='object'?id?.quoted:id;}).filter(Boolean));
  const isArc=track=>arcIds.has(track.id)||arcIds.has(track.id?.replace(/:\d+$/,''))||/^track-\d+:\d+$/.test(track.id||'');
  const appearanceRecords=[];let realistic=true,selectionAppearanceReady=false;
  let showPinOneMarkers=options.showPinOneMarkers!==false;
  const pinOneColor=globalThis.KiCadPCBRenderer?.pinOneColor;
  const appearanceLabel=document.createElement('label');appearanceLabel.append(document.createTextNode('Appearance'));
  const appearanceSelect=document.createElement('select');appearanceSelect.setAttribute('aria-label','3D board appearance');
  for(const [value,label]of [['realistic','Realistic'],['layers','Layer colors']]){const option=document.createElement('option');option.value=value;option.textContent=label;appearanceSelect.append(option);}appearanceLabel.append(appearanceSelect);
  const qualityHelp=document.createElement('p');qualityHelp.className='quality-help';qualityHelp.textContent='Sharp prioritizes crisp copper and model edges without ambient occlusion. High adds Studio ambient occlusion at a lower pixel budget. Universal evenly lights both faces and edges without shadows. Linked model availability is shown below the viewport.';const qualityStats=document.createElement('small');qualityStats.setAttribute('aria-label','3D render sampling');qualityStats.className='quality-help';renderingOptions.append(appearanceLabel,qualityLabel,lightingLabel,qualityHelp,qualityStats);
  function applyAppearance(){if(selectionAppearanceReady)selectionAppearance.restore();const useRealistic=realistic&&explode.get()===0&&!layerInspection.inspecting();for(const record of appearanceRecords){const {mesh,role,layer}=record;
    const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    if(role==='pads'){for(const material of materials)material.color.setHex(0xffffff);record.pads.forEach((pad,index)=>mesh.setColorAt(index,new THREE.Color(showPinOneMarkers&&pad.pinOne&&pinOneColor?pinOneColor:useRealistic?(padHasMaskOpening(pad,layer)?physicalColors.exposedCopper:physicalColors.coatedCopper):layerThreeColor(layer))));if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;}
    else for(const material of materials)material.color.setHex(useRealistic?physicalColors.coatedCopper:layerThreeColor(layer));
    for(const material of materials){material.metalness=useRealistic&&role!=='pads'?.08:studioMaterials.copper.metalness;material.roughness=useRealistic&&role!=='pads'?.52:studioMaterials.copper.roughness;}
  }probeCopperMaterials.sync();if(selectionAppearanceReady)setSelection(externalSelection);invalidate();}
  appearanceSelect.onchange=()=>{realistic=appearanceSelect.value==='realistic';applyAppearance();};
  const groupFor = (layer) => {
    if (!copperGroups.has(layer)) { const group = new THREE.Group(); group.name = layer; boardGroup.add(group); copperGroups.set(layer, group); group.visible=!mechanical; }
    return copperGroups.get(layer);
  };
  let silkscreen=[],silkRefreshTimer=null,silkInitTimer=null,zoneSliceTimer=null,flushPendingZones=()=>{};const pendingZoneQueue=[];
  const padOnCopper=(item,layer)=>Array.isArray(item.layers)&&item.layers.length
    ? (item.layers.includes(layer)||item.layers.includes('*.Cu')||(item.layers.includes('F&B.Cu')&&['F.Cu','B.Cu'].includes(layer)))
    : item.layer===layer;
  const refinedTracks=mechanical?{tracks:[],warnings:[]}:refineCopperTracks(board.tracks,sourceAST);geometryDiagnostics.push(...refinedTracks.warnings);
  const substratePose=substrateEnvelope(thickness,copperPlan.byLayer);
  if(substratePose.missingOuterDepths)geometryDiagnostics.push('Outer copper inner-face depths are incomplete; missing substrate faces use the nominal board envelope.');
  const outlineLoops = board.outlineLoops?.filter((loop) => loop.length >= 3) || [];
  const outer = board.outlineLoops?.[0], outlineHoles = board.outlineLoops?.slice(1) || [];
  const outerFallback = outlineLoops[0] || [
    [board.bounds.minX, board.bounds.minY], [board.bounds.maxX, board.bounds.minY],
    [board.bounds.maxX, board.bounds.maxY], [board.bounds.minX, board.bounds.maxY]
  ];
  // Saved pad/via drill loops cut the substrate itself; NPTH does not need a
  // copper annulus. Cap triangulation work and disclose omissions explicitly.
  const drilled=new Set(),acceptedDrills=[],acceptedHoleWorld=[];let drillCount=0,drillPoints=0,omittedDrills=0;
  const inside=(point,loop)=>{let result=false;for(let i=0,j=loop.length-1;i<loop.length;j=i++){const [a,b]=[loop[i],loop[j]];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])result=!result;}return result;};
  const segDistSq=(p,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],l2=dx*dx+dy*dy,t=l2>0?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l2)):0,px=a[0]+t*dx-p[0],py=a[1]+t*dy-p[1];return px*px+py*py;};
  const circleClearOfLoop=(pt,r,loop)=>{const r2=(r+1e-4)*(r+1e-4);for(let i=0,j=loop.length-1;i<loop.length;j=i++)if(segDistSq(pt,loop[j],loop[i])<=r2)return false;return true;};
  const drillOutlineCache=new Map();
  for(const item of [...nativePads,...(mechanical?[]:board.vias.filter(via=>copperPlan.viaSpans.get(via.id)?.through).map(via=>({...via,shape:'circle',width:via.size,height:via.size,drillShape:'circle',rotation:0})))]){
    if(!(item.drill>0))continue;
    const dShape=item.drillShape||'circle',dw=item.drillWidth??item.drill,dh=item.drillHeight??(dShape==='circle'?dw:undefined),ox=item.drillOffset?.[0]||0,oy=item.drillOffset?.[1]||0;
    const [cx,cy]=world(item.at);
    const dedupKey=`${Math.round(cx*1e4)},${Math.round(cy*1e4)},${Math.round((item.rotation||0)*100)},${dShape},${dw},${dh},${ox},${oy}`;
    if(drilled.has(dedupKey))continue;
    const cacheKey=`${dShape}|${dw}|${dh}|${ox}|${oy}`;
    let loop=drillOutlineCache.get(cacheKey);
    if(loop===undefined){loop=smoothDrillOutline(item,{minSegments:16});drillOutlineCache.set(cacheKey,loop||null);}
    if(!loop){omittedDrills++;continue;}
    if(outlineHoles.some(hole=>inside(item.at,hole)))continue;
    if(drillCount>=1024||drillPoints+loop.length>100000||!outer){omittedDrills++;continue;}
    const angle=(item.rotation||0)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
    const points=loop.map(([x,y])=>[cx+x*c+y*s,cy+x*s-y*c]);
    const saved=points.map(([x,y])=>[x+centerX,centerY-y]);
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(let i=0;i<saved.length;i++){const sx=saved[i][0],sy=saved[i][1];if(sx<minX)minX=sx;if(sx>maxX)maxX=sx;if(sy<minY)minY=sy;if(sy>maxY)maxY=sy;}
    const nearby=acceptedDrills.filter(d=>d.maxX>=minX-1e-8&&d.minX<=maxX+1e-8&&d.maxY>=minY-1e-8&&d.minY<=maxY+1e-8);
    const isPureCircle=dShape==='circle'&&dw===dh&&ox===0&&oy===0;
    const circleRadius=isPureCircle?dw/2:0;
    let validDrill=false;
    if(isPureCircle&&inside(item.at,outer)&&circleClearOfLoop(item.at,circleRadius,outer)&&outlineHoles.every(h=>!inside(h[0],saved)&&circleClearOfLoop(item.at,circleRadius,h))&&nearby.every(d=>d.circleRadius>0&&Math.hypot(item.at[0]-d.sx,item.at[1]-d.sy)>circleRadius+d.circleRadius+1e-4)){
      validDrill=true;
    }else{
      validDrill=drillLoopInsideBoard(saved,outer,[...outlineHoles,...nearby.map(d=>d.loop)]);
    }
    if(!validDrill){omittedDrills++;continue;}
    acceptedDrills.push({loop:saved,minX,maxX,minY,maxY,sx:item.at[0],sy:item.at[1],circleRadius});
    drilled.add(dedupKey);drillCount++;drillPoints+=points.length;acceptedHoleWorld.push(points);
  }
  if(omittedDrills)geometryDiagnostics.push(`${omittedDrills} drill loops were omitted because they overlap another cut, cross the board boundary, or exceed the triangulation budget.`);
  const outerWorld=outerFallback.map(world),allHoleWorld=[...outlineLoops.slice(1).map(loop=>loop.map(world)),...acceptedHoleWorld];
  let substrateGeometry=extrudeBoardSubstrate(THREE,outerWorld,allHoleWorld,substratePose.depth,Earcut.triangulate);
  if(!substrateGeometry){
    const fallbackShape=boardShape(board,world);
    for(const points of acceptedHoleWorld)fallbackShape.holes.push(pathFor(points,point=>point));
    substrateGeometry=new THREE.ExtrudeGeometry(fallbackShape,{depth:substratePose.depth,bevelEnabled:false,curveSegments:8});
  }
  const substrate = new THREE.Mesh(substrateGeometry,
    [configureCopperDepth(new THREE.MeshPhysicalMaterial(studioMaterials.solderMask), 'substrate'),
      configureCopperDepth(new THREE.MeshStandardMaterial(studioMaterials.substrateEdge), 'substrate')]);
  const substrateMaterials=substrate.material;
  const flexRegions=mechanical||!outer?.length?[]:pcbRenderer?.flexRegions?.(sourceAST,world)||[];
  applyFlexFinish(THREE,substrateGeometry,substrateMaterials,flexRegions);
  substrate.position.z = substratePose.bottom;
  substrate.receiveShadow = true;
  substrate.userData.record = { type: "Board", name: "Substrate", layer: "Edge.Cuts", id: "board" };
  substrate.userData.identity = viewportSceneIdentity("substrate", "Edge.Cuts", "board");
  boardGroup.add(substrate); pickables.push(substrate);
  const toRimRing=loop=>{const out=loop.map(([x,y])=>({x,y}));if(out.length>2&&Math.hypot(out[0].x-out.at(-1).x,out[0].y-out.at(-1).y)<=1e-9)out.pop();return out;};
  const edges = new THREE.LineSegments(boardRimGeometry(THREE,{extractPoints:()=>({shape:toRimRing(outerWorld),holes:allHoleWorld.map(toRimRing)})},substratePose.depth),
    new THREE.LineBasicMaterial({ color: 0x9bb7ac, transparent: true, opacity: .42 }));
  edges.position.z = substratePose.bottom; boardGroup.add(edges);
  // Keep the perimeter and routed highlight during gestures without redrawing
  // translucent models, copper fills and every drilled rim underneath it.
  const motionOutline=mechanical?null:new THREE.LineSegments(
    boardRimGeometry(THREE,{extractPoints:()=>({shape:toRimRing(outerWorld),holes:[]})},substratePose.depth),
    new THREE.LineBasicMaterial({color:0x8d9aa0,transparent:true,opacity:.55,depthWrite:false}));
  if(motionOutline){motionOutline.position.z=substratePose.bottom;motionOutline.visible=false;scene.add(motionOutline);}
  const denseBoard=refinedTracks.tracks.length+nativePads.length+board.vias.length+12*board.components.length>=6000||drillPoints>=24000;
  const denseContext=()=>denseBoard||zoneStats.vertices>=100000||selectionAppearance.stats().capturedObjects>=450;

  if(!mechanical){
  try {
    const silk=globalThis.KiCadPCBRenderer.build(sourceAST,options.path||"",{silkscreenOnly:true});
    const silkLayers=["F.SilkS","B.SilkS"].filter(layer=>silk.primitives.some(p=>p.layer===layer&&!p.hidden&&!p.hitOnly));
    for(const layer of silkLayers)groupFor(layer);
    if(silkLayers.length)geometryDiagnostics.push('Silkscreen uses saved board and footprint graphics. Text uses browser font metrics. Close views use a higher-density crop of the visible artwork.');
    for(const warning of silk.warnings.filter(w=>w.includes("not drawn exactly")))geometryDiagnostics.push(warning);
    if(silkLayers.length){
      const mountSilk=()=>{
        silkInitTimer=null;if(!active||contextLost)return;
        try{
          silkscreen=makeSilkscreen(THREE,silk.primitives,board.bounds,copperPlan.byLayer,thickness,modelDiagnostics,renderer.capabilities.getMaxAnisotropy());
          for(const {mesh,layer,setArtworkFilter} of silkscreen){
            if(layerInspection.board()||objectVisibility.mounting!=='all')setArtworkFilter(silkMountingVisible);
            groupFor(layer).add(mesh);visibilityRecord(mesh,"silkscreen",layer);rememberProbeResources(mesh);probeRegistry.sourceAdded(mesh);
          }
          if(silkscreen.length){graphicsHealth.invalidate();invalidate();}
        }catch(error){modelDiagnostics.push("Saved silkscreen could not be rendered: "+error.message);showModelDiagnostics();}
      };
      if(typeof setTimeout==='function')silkInitTimer=setTimeout(mountSilk,0);else mountSilk();
    }
  } catch(error){geometryDiagnostics.push("Saved silkscreen could not be rendered: "+error.message);}
  const layerDrillHoles=new Map();
  const pushLayerHole=(layer,at,drill,outer)=>{if(!(drill>0&&outer>drill)||!Array.isArray(at))return;const[x,y]=world(at);if(!layerDrillHoles.has(layer))layerDrillHoles.set(layer,[]);if(layerDrillHoles.get(layer).length<4096)layerDrillHoles.get(layer).push({x,y,drillRadius:drill/2,outerRadius:outer/2});};
  for(const via of board.vias){const span=copperPlan.viaSpans.get(via.id);if(!span)continue;const i0=copperPlan.layers.findIndex(l=>l.name===span.from),i1=copperPlan.layers.findIndex(l=>l.name===span.to);if(i0>=0&&i1>=0){const lo=Math.min(i0,i1),hi=Math.max(i0,i1);for(let i=lo;i<=hi;i++)pushLayerHole(copperPlan.layers[i].name,via.at,via.drill,via.size);}}
  for(const pad of nativePads){const d=pad.drillWidth||pad.drill;if(pad.nativeType==='thru_hole'&&d>0){for(const {name:layer}of copperPlan.layers)if(padOnCopper(pad,layer))pushLayerHole(layer,pad.at,d,Math.min(pad.width||0,pad.height||0));}}
  const outerZoneTasks=[],innerZoneTasks=[];
  for (const {name:layer} of copperPlan.layers) {
    const film=flexRegions.length&&['F.Cu','B.Cu'].includes(layer);
    const color=layerThreeColor(layer);
    const saved=copperPlan.byLayer.get(layer),placement=['F.Cu','B.Cu'].includes(layer)?outerCopperPlacement(layer,thickness,saved?.thickness||.035,saved?.z):{center:saved.z,base:saved.z-saved.thickness/2,thickness:saved.thickness},z=placement.center;
    for(const category of ['tracks','arcs']){
    const candidates=refinedTracks.tracks.filter(item=>item.layer===layer&&(isArc(item)?'arcs':'tracks')===category),stroke=copperStrokeBatches(THREE,candidates,{world,z,thickness:placement.thickness,holes:layerDrillHoles.get(layer)});
    if(stroke.invalid)geometryDiagnostics.push(`${layer}: invalid saved track widths or positions omitted.`);
    if(stroke.plan?.limited)geometryDiagnostics.push(`${layer}: large track caps exceed the ${stroke.plan.tolerance} mm tessellation tolerance at the 128-segment display limit.`);
    const trackMaterial=configureCopperDepth(new THREE.MeshStandardMaterial({color,...studioMaterials.copper}),'track');
    if(film)applyFlexFinish(THREE,null,[trackMaterial],flexRegions,physicalColors.coatedCopper);
    for(const batch of stroke.batches){const mesh=makeInstanced(groupFor(layer),batch.geometry,trackMaterial,batch.records,batch.place,viewportSceneIdentity('copper-track',layer,category+'-'+batch.part));if(mesh){if(film)saveFlatInstances(THREE,mesh);visibilityRecord(mesh,category,layer);pickables.push(mesh);appearanceRecords.push({mesh,role:'tracks',layer});}}
    if(!stroke.batches.length)trackMaterial.dispose();
    }
    const pads = nativePads.filter(item=>item.nativeType!=='np_thru_hole'&&padOnCopper(item,layer))
      .sort((a,b)=>Number(padHasMaskOpening(b,layer))-Number(padHasMaskOpening(a,layer)));
    const batches=new Map(),seenLayerPads=new Set();let omittedPads=0;
    for(const pad of pads){
      const exposed=padHasMaskOpening(pad,layer),mounting=pad.footprintMounting??'unknown';
      const dedup=`${Math.round((pad.at?.[0]||0)*1e4)},${Math.round((pad.at?.[1]||0)*1e4)},${Math.round((pad.rotation||0)*100)},${pad.shape},${pad.width},${pad.height},${pad.drill||0},${mounting}`;
      if(seenLayerPads.has(dedup))continue;seenLayerPads.add(dedup);
      const key=JSON.stringify([exposed,pad.shape,pad.width,pad.height,pad.roundrectRatio,pad.drill,pad.drillShape,pad.drillWidth,pad.drillHeight,pad.drillOffset,pad.customAnchor,pad.customPrimitives]);
      if(!batches.has(key)){
        const outline=smoothPadOutline(pad);
        if(!outline||batches.size>=256){omittedPads++;continue;}
        if(outline.tessellation.limited)geometryDiagnostics.push(`${layer}: a pad contour retains validated geometry because the 0.0025 mm tolerance could not be met within hole-containment/display limits.`);
        batches.set(key,{outline,exposed,byMounting:new Map()});
      }
      const byMounting=batches.get(key).byMounting;
      if(!byMounting.has(mounting))byMounting.set(mounting,[]);
      byMounting.get(mounting).push(pad);
    }
    if(omittedPads)geometryDiagnostics.push(`${layer}: ${omittedPads} unsupported/ambiguous pad shapes omitted; no rectangular stand-ins were substituted.`);
    const exposedPadMaterial=batches.size?copperCapMaterials(THREE,'pad',{color:0xffffff,...studioMaterials.copper},{logarithmicDepth:true}):null;
    const coatedPadMaterial=batches.size?copperCapMaterials(THREE,'coatedPad',{color:0xffffff,...studioMaterials.copper},{logarithmicDepth:true}):null;
    if(film&&coatedPadMaterial)applyFlexFinish(THREE,null,coatedPadMaterial,flexRegions,physicalColors.coatedCopper);
    let usedExposed=false,usedCoated=false;
    for(const [key,batch]of batches){const geometry=padExtrusion(batch.outline,placement.thickness);
      const padMaterial=batch.exposed?exposedPadMaterial:coatedPadMaterial;
      if(batch.exposed)usedExposed=true;else usedCoated=true;
      for(const [mounting,pads] of batch.byMounting){
        const padMesh=makeInstanced(groupFor(layer),geometry,padMaterial,pads,(object,pad)=>{const[x,y]=world(pad.at);object.position.set(x,y,placement.base);object.rotation.z=(pad.rotation||0)*Math.PI/180;},viewportSceneIdentity('copper-pad',layer,JSON.stringify([key,mounting])));
        if(padMesh){if(film&&!batch.exposed)saveFlatInstances(THREE,padMesh);visibilityRecord(padMesh,'pads',layer,mounting);pickables.push(padMesh);appearanceRecords.push({mesh:padMesh,role:'pads',layer,pads});}
      }
    }
    if(exposedPadMaterial&&!usedExposed)exposedPadMaterial.forEach(m=>m.dispose());
    if(coatedPadMaterial&&!usedCoated)coatedPadMaterial.forEach(m=>m.dispose());
    const targetZoneQueue=['F.Cu','B.Cu'].includes(layer)?outerZoneTasks:innerZoneTasks;
    for(const zone of savedZones.forLayer(layer))targetZoneQueue.push({zone,layer,color,placement,z});
  }
  const deferredOuterZones=[];
  for(const entry of outerZoneTasks){
    if(typeof setTimeout==='function'&&entry.zone.size>4096)deferredOuterZones.push(entry);
    else buildZoneEntry(entry);
  }
  pendingZoneQueue.push(...deferredOuterZones,...innerZoneTasks);
  function buildZoneEntry(entry){
    const {zone,layer,color,placement,z}=entry;
    const record={id:zone.id,contour:zone.contour,layer,net:zone.net,filled:zone.filled,type:zone.filled?'Zone':'Zone boundary'};
    const depth=zone.filled?(['F.Cu','B.Cu'].includes(layer)?zoneSurfaceZ(layer,placement):placement.center):z;
    let geometry;
    try{
      const built=savedZoneBufferGeometry(THREE,zone,{world,triangulate:Earcut.triangulate,maxBytes:zoneBudget-zoneStats.retainedBytes});
      geometry=built.geometry;
      zoneStats.retainedBytes+=built.bytes;zoneStats.renderedContours++;zoneStats.vertices+=built.vertices;
    }catch(error){
      zoneStats.rejected++;
      zoneBuffers.push({record,geometry:null,depth});
      if(zoneStats.rejected<=16)(typeof modelDiagnostics!=='undefined'?modelDiagnostics:geometryDiagnostics).push(`${layer}: saved zone ${zone.id} contour ${zone.contour}: ${error.message}`);
      return null;
    }
    zoneBuffers.push({record,geometry,depth});
    const useRealistic=realistic&&explode.get()===0&&!layerInspection.inspecting();
    const mesh=zone.filled?new THREE.Mesh(geometry,
      configureCopperDepth(new THREE.MeshStandardMaterial({color:useRealistic?physicalColors.coatedCopper:color,metalness:useRealistic?.08:studioMaterials.copper.metalness,roughness:useRealistic?.52:studioMaterials.copper.roughness,side:THREE.DoubleSide,depthWrite:true}),'zone')):
      new THREE.LineLoop(geometry,new THREE.LineBasicMaterial({color:layerThreeColor(layer),transparent:true,opacity:.6}));
    mesh.position.z=depth;mesh.userData.record=record;groupFor(layer).add(mesh);
    visibilityRecord(mesh,zone.filled?'fills':'polygons',layer);
    if(zone.filled&&['F.Cu','B.Cu'].includes(layer))applyFlexFinish(THREE,mesh.geometry,[mesh.material],flexRegions,physicalColors.coatedCopper);
    if(zone.filled){pickables.push(mesh);appearanceRecords.push({mesh,role:'zone',layer});}
    return mesh;
  }
  flushPendingZones=(predicate=null)=>{
    if(!predicate){clearTimeout(zoneSliceTimer);zoneSliceTimer=null;}
    if(!pendingZoneQueue.length)return;
    const added=[],remaining=[];
    for(let i=0;i<pendingZoneQueue.length;i++){
      const entry=pendingZoneQueue[i];
      if(!predicate||predicate(entry)){const mesh=buildZoneEntry(entry);if(mesh)added.push(mesh);}
      else remaining.push(entry);
    }
    pendingZoneQueue.length=0;
    if(remaining.length)pendingZoneQueue.push(...remaining);
    for(const mesh of added){rememberProbeResources(mesh);probeRegistry.sourceAdded(mesh);}
    if(added.length){
      if(selectionAppearanceReady&&Object.keys(externalSelection).length)setSelection(externalSelection);
      graphicsHealth.invalidate();invalidate();
    }
    if(typeof showModelDiagnostics==='function')showModelDiagnostics();
  };
  if(deferredOuterZones.length){
    const stepOuterZones=()=>{
      zoneSliceTimer=null;
      if(!active||contextLost)return;
      const start=globalThis.performance?.now?.()||0,added=[];
      while(pendingZoneQueue.length&&['F.Cu','B.Cu'].includes(pendingZoneQueue[0].layer)){
        const mesh=buildZoneEntry(pendingZoneQueue.shift());
        if(mesh)added.push(mesh);
        if((globalThis.performance?.now?.()||0)-start>=8)break;
      }
      for(const mesh of added){rememberProbeResources(mesh);probeRegistry.sourceAdded(mesh);}
      if(added.length){
        if(selectionAppearanceReady&&Object.keys(externalSelection).length)setSelection(externalSelection);
        graphicsHealth.invalidate();invalidate();
      }
      if(pendingZoneQueue.length&&['F.Cu','B.Cu'].includes(pendingZoneQueue[0].layer))zoneSliceTimer=setTimeout(stepOuterZones,0);
      else if(typeof showModelDiagnostics==='function')showModelDiagnostics();
    };
    zoneSliceTimer=setTimeout(stepOuterZones,0);
  }
  const viaBatches=new Map();let omittedVias=0;
  for(const via of board.vias){
    const span=copperPlan.viaSpans.get(via.id);
    const key=span&&JSON.stringify([via.size,via.drill,span.zMin,span.zMax]);
    if(!key){omittedVias++;continue;}
    if(!viaBatches.has(key)){
      const outline=smoothPadOutline({shape:'circle',width:via.size,height:via.size,drill:via.drill,drillShape:'circle'});
      if(!outline||viaBatches.size>=128){omittedVias++;continue;}
      viaBatches.set(key,{outline,span,vias:[],annuliByLayer:new Map()});
    }
    const batch=viaBatches.get(key);
    batch.vias.push(via);
    for(const layer of span.annulusLayers){
      if(!batch.annuliByLayer.has(layer))batch.annuliByLayer.set(layer,[]);
      batch.annuliByLayer.get(layer).push(via);
    }
  }
  if(omittedVias)geometryDiagnostics.push(`${omittedVias} via bodies with unsupported annuli or unknown saved spans omitted.`);
  const viaWallMaterial=viaBatches.size?configureCopperDepth(new THREE.MeshStandardMaterial({color:physicalColors.exposedCopper,...studioMaterials.copper,side:THREE.DoubleSide}),'barrel'):null;
  for(const[key,batch]of viaBatches){const geometry=drillWallGeometry(THREE,smoothDrillOutline({drill:batch.vias[0].drill,drillShape:'circle'}),batch.span.zMax-batch.span.zMin);
    // Render the saved bore wall, not a solid annulus through the dielectric.
    const mesh=makeInstanced(boardGroup,geometry,viaWallMaterial,batch.vias,(object,via)=>{const[x,y]=world(via.at);object.position.set(x,y,batch.span.zMin);},viewportSceneIdentity('via-barrel',batch.span.from+'-'+batch.span.to,key));if(mesh){visibilityRecord(mesh,'vias',batch.span.through?'through':batch.span.from+'-'+batch.span.to);pickables.push(mesh);viaExplode.push({mesh,span:batch.span});}}
  geometryDiagnostics.push('Outer copper uses saved plan centers/thickness (or the disclosed stackup fallback) with a 0.001 mm outward display offset; the substrate spans the outer copper inner faces. Saved zone fills are opaque zero-height display films inset by the smaller of 0.005 mm or one quarter of the copper thickness. Via bodies show the saved drill wall; plating thickness is not inferred.');
  const viaCapMaterial=viaBatches.size?copperCapMaterials(THREE,'via',{color:physicalColors.exposedCopper,...studioMaterials.copper},{logarithmicDepth:true}):null;
  // Copper rings use the same layer policy as Layout. Barrel span is independent.
  for(const {name:layer} of copperPlan.layers)for(const [key,batch]of viaBatches){
    const vias=batch.annuliByLayer.get(layer);
    if(!vias)continue;
    const saved=copperPlan.byLayer.get(layer),placement=['F.Cu','B.Cu'].includes(layer)?outerCopperPlacement(layer,thickness,saved.thickness,saved.z):{base:saved.z-saved.thickness/2,thickness:saved.thickness},geometry=padExtrusion(batch.outline,placement.thickness);
    const cap=makeInstanced(groupFor(layer),geometry,viaCapMaterial,vias,(object,via)=>{const[x,y]=world(via.at);object.position.set(x,y,placement.base);},viewportSceneIdentity('via-annulus',layer,key));
    if(cap){visibilityRecord(cap,'vias',layer);pickables.push(cap);}
  }
  }
  const netInspectionSource={
    board:{...board,tracks:refinedTracks.tracks},plan:copperPlan,zones:zoneBuffers,
    sourceLimited:zoneSourceStats.omitted>0||zoneSourceStats.invalid>0,
    pads:mechanical?[]:nativePads,world,colorForLayer:layerThreeColor,boardDepth:thickness
  };
  const netInspection=createNetInspection(THREE,{...netInspectionSource,logarithmicDepth:true});
  const rawNetInspectionUpdate=netInspection.update.bind(netInspection);
  netInspection.update=(selection,enabled)=>{
    if(enabled&&selection&&Object.keys(selection).length&&pendingZoneQueue.length){
      const nets=selectionNetNames(selection,board),uuids=new Set(Array.isArray(selection.uuids)?selection.uuids:[]);
      flushPendingZones(entry=>nets.has(entry.zone.net)||uuids.has(entry.zone.id));
    }
    return rawNetInspectionUpdate(selection,enabled,{mounting:objectVisibility.mounting,padVisible:padMountingVisible});
  };
  scene.add(netInspection.group);
  let dcProbeMode=false;
  const dcViewport=createDCCopperViewport(THREE,{
    canvas:renderer.domElement,getCamera:()=>camera,
    getCopperMeshes:()=>[
      ...pickables.filter(mesh=>copperGroups.get(mesh.parent?.name)===mesh.parent).map(mesh=>({mesh,layer:mesh.parent.name})),
      ...netInspection.group.children.filter(mesh=>mesh.isMesh&&!mesh.userData.explodeSpan).map(mesh=>({mesh,layer:mesh.userData.layer||mesh.userData.record?.layer}))
    ],
    getLayerZ:layer=>dcBoardLayerZ(copperPlan.byLayer,explode,layer),
    centerX,centerY,isActive:()=>active&&!contextLost&&!mechanical
  });
  dcViewport.setProbeMode=enabled=>{dcProbeMode=active&&!mechanical&&Boolean(enabled);return dcProbeMode;};
  let fullNet3D=true;
  const netInspectionHelp=document.createElement('p');netInspectionHelp.className='quality-help';netInspectionHelp.hidden=true;renderingOptions.append(netInspectionHelp);
  applyAppearance();
  const parts = new THREE.Group(); boardGroup.add(parts);
  const proxyPoses = footprintProxies(board);
  const componentMesh = makeInstanced(parts, new RoundedBoxGeometry(1, 1, 1, 2, .06),
    new THREE.MeshStandardMaterial(studioMaterials.proxy), board.components,
    (object, part) => { const pose = proxyPoses.get(part); const [x, y] = world(pose?.at || part.at); const below = part.layer?.startsWith("B.");
      object.position.set(x, y, below ? bottom - 1.1 : top + 1.1);
      object.rotation.set(0, 0, pose?.rotation || 0);
      object.scale.set(pose?.width || 0, pose?.height || 0, pose ? 2.1 : 0); },
    viewportSceneIdentity("component", "F.Fab", "proxies"));
  if(componentMesh){componentMesh.userData.footprintStandIns=true;pickables.push(componentMesh);}
  if (componentMesh) { componentMesh.castShadow = true; componentMesh.receiveShadow = true; }
  const componentIndexes = uniqueComponentIndexes(board.components);
  const componentMatrices = board.components.map((_, index) => {
    const matrix = new THREE.Matrix4();
    componentMesh?.getMatrixAt(index, matrix);
    return matrix;
  });
  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const modelGroups = new Map(), loadedModelIndexes = new Set();
  let stepClient=null;
  let modelInventoryPending=Boolean(options.boardPath);
  const pendingModelCounts=new Map();
  let population = board.components.map(() => true);
  let modelBatchTimer=null;
  function updateComponentVisibility(changedIndex) {
    const matrix=new THREE.Matrix4();
    const indexes=Array.isArray(changedIndex)?changedIndex:Number.isInteger(changedIndex)?[changedIndex]:board.components.map((_,index)=>index);
    for(const index of indexes){const part=board.components[index];matrix.copy(componentMatrices[index]);matrix.elements[14]+=explode.componentOffset(part.layer?.startsWith('B.')?'back':'front');componentMesh?.setMatrixAt(index,
      population[index]&&objectVisibility.visible('bodies',part.layer,part.footprintMounting??'unknown')&&!modelInventoryPending&&!pendingModelCounts.has(index)&&!loadedModelIndexes.has(index)?matrix:hiddenMatrix);}
    // Restoring a fallback after a failed load can expand the instance bounds.
    if (componentMesh) {
      componentMesh.instanceMatrix.needsUpdate = true;
      if(changedIndex===undefined||(Array.isArray(changedIndex)?changedIndex.some(idx=>!loadedModelIndexes.has(idx)):!loadedModelIndexes.has(changedIndex))){
        componentMesh.computeBoundingSphere();
        componentMesh.computeBoundingBox();
      }
    }
    const visibleGroup=(index,group)=>{const part=board.components[index];group.visible=population[index]&&objectVisibility.visible('bodies',part.layer,part.footprintMounting??'unknown');explode.component(group,part.layer?.startsWith('B.')?'back':'front');};
    if(changedIndex===undefined){for(const [index,group]of modelGroups)visibleGroup(index,group);}
    else for(const index of indexes){const group=modelGroups.get(index);if(group)visibleGroup(index,group);}
    renderer.shadowMap.needsUpdate=true;
    invalidate();
  }
  const modelDiagnostics = Array.isArray(options.assetWarnings)
    ? options.assetWarnings.filter(item => typeof item === "string").slice(0, 48).map(item => item.slice(0, 500)) : [];
  if(!mechanical&&zoneSourceStats.unfilled)modelDiagnostics.push(`${zoneSourceStats.unfilled} zones have no saved copper fill; only their boundaries are shown.`);
  if(!mechanical&&(zoneSourceStats.omitted||zoneSourceStats.invalid||zoneStats.rejected))modelDiagnostics.push(`Saved zones omitted: ${zoneSourceStats.omitted} beyond the contour index, ${zoneSourceStats.invalid} invalid and ${zoneStats.rejected} rejected during geometry creation.`);
  modelDiagnostics.push(...geometryDiagnostics.filter(message=>!mechanical||!/copper|pad shapes|annuli|via bodies/i.test(message)));
  const diagText=document.createTextNode(''),diagDetails=document.createElement('details'),diagSummary=document.createElement('summary'),diagList=document.createElement('ul');
  diagDetails.append(diagSummary,diagList);notice.replaceChildren(diagText,diagDetails);
  let diagListDirty=true;
  function populateModelDiagnosticsList(){
    if(!diagListDirty)return;diagListDirty=false;diagList.replaceChildren();
    const resolved=loadedModelIndexes.size;
    const waiting=modelInventoryPending?'Checking linked model references.':pendingModelCounts.size?('Loading linked models for '+pendingModelCounts.size+' footprints.'):null;
    const fallbackCount=modelInventoryPending?0:board.components.length-resolved-[...pendingModelCounts.keys()].filter(index=>!loadedModelIndexes.has(index)).length;
    const fallbackNote=fallbackCount?`${fallbackCount} footprints have no loaded model; bounded stand-ins use available saved footprint bounds.`:null;
    for(const message of ['Mask openings follow saved pad layer flags; this is not a reconstructed solder-mask solid.',...[waiting,fallbackNote].filter(Boolean),...modelDiagnostics]){const row=document.createElement('li');row.textContent=message;diagList.append(row);}
  }
  diagDetails.addEventListener('toggle',()=>{if(diagDetails.open)populateModelDiagnosticsList();});
  showModelDiagnostics();
  function showModelDiagnostics() {
    const resolved = loadedModelIndexes.size;
    const problems = modelDiagnostics.length;
    diagText.data = `Material preview · linked models ${resolved}/${board.components.length}`;
    diagSummary.textContent = problems?`${problems} rendering notes`:'Rendering details';
    diagListDirty = true;
    if(diagDetails.open)populateModelDiagnosticsList();
    if(!pendingModelCounts.size)notice.title = modelDiagnostics.join("\n");
  }
  function modelWrappers(index){return modelGroups.has(index)?2:3;}
  function retainModel(root,index){
    try{
      modelGraph.checkTemplate(root,modelWrappers(index));
      return modelResources.retain(root,modelGeometryBudget,modelTextureBudget);
    }catch(error){
      modelResources.discard(root);
      throw error;
    }
  }
  async function sceneFromAsset(entry, asset, consumeBytes, index) {
    const base64 = asset?.base64;
    if (typeof base64 !== "string" || base64.length > 11_200_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
      throw new Error("invalid or oversized model asset response");
    }
    const bytes = entry.embeddedAsset ? await globalThis.KiCadEmbeddedModels.decode(asset, fzstd.decompress)
      : globalThis.KiCadEmbeddedModels.decodeBase64(base64);
    if (bytes.byteLength > 8 * 1024 * 1024) throw new Error("model asset exceeds 8 MiB");
    consumeBytes(bytes.byteLength);
    if (["step","stp"].includes(entry.format)) {
      stepClient ||=new globalThis.KiCadStepDecoder.Client(new URL("step-worker.js",location.href).href);
      const meshes=await stepClient.decode(bytes), group=new THREE.Group();
      for(const mesh of meshes){
        const geometry=new THREE.BufferGeometry();geometry.setAttribute("position",new THREE.BufferAttribute(mesh.positions,3));geometry.setIndex(new THREE.BufferAttribute(mesh.index,1));
        if(mesh.normals)geometry.setAttribute("normal",new THREE.BufferAttribute(mesh.normals,3));else geometry.computeVertexNormals();
        const material=new THREE.MeshStandardMaterial({color:new THREE.Color(...mesh.color),roughness:.65,metalness:.1});
        group.add(new THREE.Mesh(geometry,material));
      }
      return retainModel(group,index);
    }
    if (entry.format === "glb") {
      try {
        preflightModelGLB(bytes,modelGraph.limit,{
          maxAccessorBytes:modelGeometryBudget,maxTextureBytes:modelTextureBudget,maxTextureDimension:graphics.maxDimension
        });
      } catch(error) {
        if(['MODEL_GRAPH_BUDGET','MODEL_ALLOCATION_BUDGET'].includes(error.code))modelGraph.rejectPreflight();
        throw error;
      }
      return retainModel((await new GLTFLoader().parseAsync(bytes.buffer, "")).scene,index);
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const prepared = prepareVRMLSource(text);
    return retainModel(restoreVRMLNames(new VRMLLoader().parse(prepared.source), prepared.identifiers),index);
  }
  async function loadRepositoryModels(modelSource) {
    if (!options.boardPath) return;
    let inventory;
    try {
      const paths=options.assetPathsPromise?await options.assetPathsPromise:options.assetPaths;
      if(!active||captureAbort.signal.aborted)return;
      for(const warning of (Array.isArray(options.assetWarnings)?options.assetWarnings:[]).filter(item=>typeof item==='string').slice(0,48).map(item=>item.slice(0,500)))if(!modelDiagnostics.includes(warning))modelDiagnostics.push(warning);
      inventory = globalThis.KiCadRepoModels.collectParsed(modelSource, options.boardPath, paths);
      modelSource = null;
    }
    catch (error) {
      if(!active||captureAbort.signal.aborted)return;
      modelDiagnostics.push(`Cannot read model references: ${error.message}`);
      modelInventoryPending=false;updateComponentVisibility();refreshFallbackViews();showModelDiagnostics();return;
    }
    modelDiagnostics.push(...inventory.diagnostics);
    const cache = createModelTemplateCache(inventory.models);
    const componentIndexes=new Map(board.components.map((component,index)=>[component.id,index]));
    for(const entry of inventory.models){
      const index=componentIndexes.get(entry.footprintId);
      if(index!==undefined)pendingModelCounts.set(index,(pendingModelCounts.get(index)||0)+1);
    }
    modelInventoryPending=false;updateComponentVisibility();refreshFallbackViews();showModelDiagnostics();
    let decodeSliceStart=globalThis.performance?.now?.()||0;
    const yieldIfBusy=async()=>{
      const now=globalThis.performance?.now?.()||0;
      if(now-decodeSliceStart>8&&typeof setTimeout==='function'){
        await new Promise(r=>setTimeout(r,0));
        decodeSliceStart=globalThis.performance?.now?.()||0;
        if(!active)throw Error('3D viewer closed before model decoding.');
      }
    };
    const stagedIndexes=new Set(),stagedGroups=[];let fallbackDirty=false;
    function flushModelBatch(){
      clearTimeout(modelBatchTimer);modelBatchTimer=null;
      if(!active)return;
      if(stagedIndexes.size){
        updateComponentVisibility([...stagedIndexes]);
        stagedIndexes.clear();
      }
      if(stagedGroups.length){
        const tempBox=new THREE.Box3();
        for(const group of stagedGroups){group.updateWorldMatrix(true,true);clipBounds.union(tempBox.setFromObject(group));rememberProbeResources(group);probeRegistry.sourceAdded(group);}
        stagedGroups.length=0;
        const loadedSphere=clipBounds.getBoundingSphere(new THREE.Sphere());fittedRadius=loadedSphere.radius;fittedCenter.copy(loadedSphere.center);updateClipping();
        if(Object.keys(externalSelection).length)setSelection(externalSelection);
      }
      if(fallbackDirty){fallbackDirty=false;refreshFallbackViews();}
      showModelDiagnostics();
    }
    function scheduleModelBatch(){
      if(modelBatchTimer!==null||!active)return;
      if(typeof setTimeout==='function')modelBatchTimer=setTimeout(flushModelBatch,90);
      else flushModelBatch();
    }
    let totalBytes = 0, cursor = 0;
    async function one(entry) {
      const index = componentIndexes.get(entry.footprintId);
      if (index === undefined) { modelDiagnostics.push(`${entry.reference}: footprint identity not found`); cache.release(entry); return; }
      try {
        const template = await cache.get(entry, async () => {
          const asset = entry.embeddedAsset || await options.loadAsset?.(entry.path);
          if(!active)throw Error('3D viewer closed before model decoding.');
          if(!['step','stp'].includes(entry.format))await yieldIfBusy();
          return sceneFromAsset(entry, asset, bytes => {
            totalBytes += bytes;
            if (totalBytes > 24 * 1024 * 1024) throw new Error("Decoded 3D model assets exceed 24 MiB in this viewer");
          },index);
        });
        if (!active) return;
        await yieldIfBusy();
        if (!active) return;
        modelGraph.admit(template,modelWrappers(index),()=>{
          const clone = cache.isLastUse(entry)?template:template.clone(true);
          modelResources.retainClone(clone,modelGeometryBudget,modelTextureBudget);
          let meshCount = 0;
          clone.traverse(object => {
            if (object.isMesh && object.geometry?.attributes?.position?.count) {
              meshCount++;
              object.castShadow = true; object.receiveShadow = true;
              object.userData.record = { ...board.components[index], type: "Component", modelPath: entry.path };
              pickables.push(object);
            }
          });
          if (!meshCount) throw new Error("asset has no drawable mesh");
          const pose = globalThis.KiCadRepoModels.modelPose(entry, centerX, centerY, thickness);
          const group = new THREE.Group();
          const modelClearance = (entry.footprint?.layer === 'B.Cu' ? -1 : 1) * .002;
          group.position.set(pose.position[0], pose.position[1], pose.position[2] + modelClearance);
          group.rotation.z = pose.footprintAngle;
          const local = new THREE.Group();
          // KiCad's VRML exporter composes X/Y/Z model rotations before footprint rotation.
          local.rotation.set(...pose.modelRotation, "ZYX");
          local.scale.set(...pose.scale);
          local.add(clone); group.add(local);
          if (!modelGroups.has(index)) {
            const footprintModels = new THREE.Group();
            modelGroups.set(index, footprintModels); parts.add(footprintModels);
          }
          modelGroups.get(index).add(group);
          loadedModelIndexes.add(index);
          if (entry.format === "glb") modelDiagnostics.push(`${entry.reference}: GLB geometry is interpreted in millimetres.`);
          stagedIndexes.add(index);
          stagedGroups.push(group);
        });
      } catch (error) {
        if(active)modelDiagnostics.push(`${entry.reference}: ${entry.path}: ${error?.message || String(error)}`);
      } finally {
        cache.release(entry);
        if(active){
          const remaining=pendingModelCounts.get(index)-1;
          if(remaining)pendingModelCounts.set(index,remaining);
          else {
            pendingModelCounts.delete(index);
            if(!loadedModelIndexes.has(index)){stagedIndexes.add(index);fallbackDirty=true;}
          }
          scheduleModelBatch();
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(decodeConcurrency, inventory.models.length) }, async () => {
      while (cursor < inventory.models.length && active) await one(inventory.models[cursor++]);
    }));
    cache.clear();
    stepClient?.dispose();
    stepClient=null;
    if(active) {
      flushModelBatch();
      setSelection(externalSelection);
      // Fit real model height after asynchronous decoding, but never undo an
      // orbit/zoom the user has already started during loading.
      if (!userAdjustedCamera && loadedModelIndexes.size) fit();
      else invalidate();
    }
  }

  let fittedRadius = Math.hypot(width, height, thickness + 5) / 2;const fittedCenter=new THREE.Vector3(),clipBounds=new THREE.Box3();
  function updateClipping() {
    const range = boardClipRange(
      camera.position.distanceTo(controls.target),
      fittedRadius + fittedCenter.distanceTo(controls.target),
      Boolean(camera.isOrthographicCamera)
    );
    camera.near = range.near; camera.far = range.far; camera.updateProjectionMatrix();
  }
  controls.addEventListener("change", updateClipping);
  let cachedCanvasRect=null;
  function sizeViewport() {
    const viewportWidth = Math.max(1, canvasHost.clientWidth), viewportHeight = Math.max(1, canvasHost.clientHeight);
    cachedCanvasRect=null;
    const plan=qualityViewport(viewportWidth,viewportHeight,globalThis.devicePixelRatio,graphics.maxDimension,quality,graphics),ratio=plan.ratio;
    fullPixelRatio=ratio;
    if(renderer.domElement.width!==Math.floor(viewportWidth*ratio)||renderer.domElement.height!==Math.floor(viewportHeight*ratio))graphicsHealth.invalidate();
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    renderer.setSize(viewportWidth, viewportHeight, false); resizeProjection(camera,viewportWidth / viewportHeight);
    if(pipeline){pipeline.composer.setPixelRatio(ratio);pipeline.composer.setSize(viewportWidth,viewportHeight);}
    camera.updateProjectionMatrix();
    const sampling=plan.width+' × '+plan.height+' px · '+(pipeline?.fxaa?'FXAA':pipeline?'SMAA':gl.getContextAttributes()?.antialias?'native MSAA':'driver antialiasing unavailable');if(qualityStats.textContent!==sampling)qualityStats.textContent=sampling;
    invalidate();
  }
  let lastFitWidth=0,lastFitHeight=0;
  function fit(view = 'iso') {
    wheelZoom.clear();sizeViewport();
    lastFitWidth=Math.max(1,canvasHost.clientWidth);lastFitHeight=Math.max(1,canvasHost.clientHeight);
    boardGroup.updateWorldMatrix(true, true);
    const bounds=new THREE.Box3().setFromObject(boardGroup),sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const radius = Number.isFinite(sphere.radius) && sphere.radius > 0 ? sphere.radius : Math.hypot(width, height, thickness + 5) / 2;
    const center = sphere.radius > 0 ? sphere.center : new THREE.Vector3();
    const preset=boardViewPreset(view),direction = new THREE.Vector3(...preset.direction).normalize();
    const distance = boxFitDistance(bounds.getSize(new THREE.Vector3()).toArray(),direction.toArray(),45,camera.aspect,.85,preset.up)||sphereFitDistance(radius, 45, camera.aspect) || extent * 3;
    fitProjection(camera,distance);
    fittedRadius = radius;fittedCenter.copy(center);clipBounds.copy(bounds);
    controls.maxDistance = Math.max(extent * 8, distance * 4);
    camera.position.copy(center).addScaledVector(direction, distance);
    camera.up.fromArray(preset.up); controls.target.copy(center); controls.update(); updateClipping();
  }
  action("Fit", () => {userAdjustedCamera=true;fit();},'M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5M8 8h8v8H8Z','Fit board to viewport');
  const viewSelect=document.createElement('select');viewSelect.className='view-select';viewSelect.title='Choose a board viewing side';viewSelect.setAttribute('aria-label','3D camera view');const viewPrompt=document.createElement('option');viewPrompt.value='';viewPrompt.disabled=true;viewPrompt.textContent='View';viewSelect.append(viewPrompt);
  for(const {id,label}of boardViewPresets){const item=document.createElement('option');item.value=id;item.textContent=label;viewSelect.append(item);}viewSelect.value='';viewSelect.onchange=()=>{userAdjustedCamera=true;fit(viewSelect.value);viewSelect.value='';};bar.append(viewSelect);
  const projectionButton=action('Ortho',()=>{userAdjustedCamera=true;setOrthographic(!camera.isOrthographicCamera);},'M4 4h16v16H4z M4 10h16 M10 4v16','Orthographic projection');projectionButton.setAttribute('aria-pressed','false');projectionButton.title='Orthographic projection: parallel edges and undistorted top views';
  function setOrthographic(enabled){wheelZoom.clear();camera=projectionCamera(THREE,camera,controls,Boolean(enabled));terminalAnnotations.setCamera(camera);projectionButton.setAttribute('aria-pressed',String(Boolean(camera.isOrthographicCamera)));createPipeline();sizeViewport();controls.update();updateClipping();invalidate();return Boolean(camera.isOrthographicCamera);}
  const divider=document.createElement('span');divider.className='divider';divider.setAttribute('aria-hidden','true');bar.append(divider);
  const measureButton=action('Measure',()=>setMeasurementMode(!measuring),'M3 17 17 3l4 4L7 21ZM7 13l3 3M10 10l2 2M13 7l3 3','Measure distance between 3D surfaces');measureButton.setAttribute('aria-pressed','false');
  const displayButton=action('Display',()=>setDisplayOpen(visibilityOptions.hidden),'M3 6h18M3 12h18M3 18h18M7 3v6M17 9v6M10 15v6','3D display settings');displayButton.setAttribute('aria-expanded','false');displayButton.setAttribute('aria-controls',visibilityOptions.id);
  const explodeLabel=document.createElement('label');explodeLabel.className='explode-control';explodeLabel.title='Expand saved copper layers, vias and components. The represented substrate fades to reveal inner copper; separate dielectric and metal-core solids are unavailable.';
  const explodeCaption=document.createElement('span');explodeCaption.textContent='Expand';const explodeSlider=document.createElement('input');explodeSlider.type='range';explodeSlider.min='0';explodeSlider.max='100';explodeSlider.step='1';explodeSlider.value='0';explodeSlider.setAttribute('aria-label','Expand board layers');const explodeValue=document.createElement('output');explodeValue.textContent='0%';explodeLabel.append(explodeCaption,explodeSlider,explodeValue);explodeLabel.hidden=mechanical;bar.append(explodeLabel);
  const secondaryTools=document.createElement('div');secondaryTools.className='secondary-tools';secondaryTools.id='more-3d-tools';secondaryTools.setAttribute('role','group');secondaryTools.setAttribute('aria-label','More 3D tools');secondaryTools.append(projectionButton,divider,measureButton,displayButton,explodeLabel);bar.append(secondaryTools);
  const moreButton=document.createElement('button');moreButton.type='button';moreButton.textContent='More';moreButton.setAttribute('aria-label','More 3D tools');moreButton.setAttribute('aria-controls',secondaryTools.id);bar.append(moreButton);
  const flex=mechanical?null:mountFlex(THREE,{
    ast:sourceAST,outline:outerWorld,world,half:top,host:canvasHost,toolbar:secondaryTools,invalidate,
    context:{board,parts,flexRegions,tracks:refinedTracks.tracks,zones:savedZones,padOnCopper,plan:copperPlan},
    enter(){setMeasurementMode(false);hideTraceSnap();clearAnalysisHover();menu.hidden=true;}
  });
  const compactToolbar=mountCompactToolbar({host,moreButton,panel:secondaryTools,force:options.compactControls===true});
  moreButton.addEventListener('click',()=>compactToolbar.toggle());
  for(const control of [projectionButton,measureButton,displayButton])control.addEventListener('click',()=>{if(compactToolbar.open){compactToolbar.close();moreButton.focus();}});
  const closeCompactTools=event=>{const path=event.composedPath();if(!path.includes(moreButton)&&!path.includes(secondaryTools))compactToolbar.close();};
  const escapeCompactTools=event=>{if(event.key==='Escape'&&compactToolbar.open){compactToolbar.close();moreButton.focus();event.preventDefault();event.stopImmediatePropagation();}};
  document.addEventListener('pointerdown',closeCompactTools);shadow.addEventListener('keydown',escapeCompactTools,true);
  function syncLayerContext(){
    const opacity=Math.min(explode.substrateOpacity(),layerInspection.substrateOpacity());
    updateSubstrateMaterials(substrateMaterials,substrate.material,explode.get()>0||layerInspection.inspecting(),opacity);
    edges.material.opacity=Math.min(.42*(layerInspection.overview()?1:opacity),edges.material.userData.selectionOpacityCap??1);
    edges.visible=layerInspection.visible('Edge.Cuts');
  }
  function applyExpand(value,syncSlider=true){if(value>0)flushPendingZones();const wasExpanded=explode.get()>0,amount=explode.set(mechanical?0:value),expanded=amount>0;if(syncSlider)explodeSlider.value=String(Math.round(amount));explodeValue.textContent=Math.round(amount)+'%';for(const [name,group]of copperGroups)explode.layer(group,name);for(const {mesh,span}of viaExplode)explode.barrels(mesh,span);
    syncLayerContext();
    analysisOverlay?.boardLayerPlacement?.update(analysisOverlay.group);syncTraceResistance();updateComponentVisibility();if(wasExpanded!==expanded)applyAppearance();else {explode.overlay(netInspection.group);selectionGeometry.refreshTransforms();footprintFocus.refreshTransforms();}probeRegistry.forEach(probe=>probe.setExplode?.(amount));clipBounds.setFromObject(boardGroup);const boundsSphere=clipBounds.getBoundingSphere(new THREE.Sphere());fittedRadius=boundsSphere.radius;fittedCenter.copy(boundsSphere.center);updateClipping();renderer.shadowMap.needsUpdate=true;invalidate();return amount;}
  let explodeFrame=0;
  function setExplode(value){userAdjustedCamera=true;if(explodeFrame){cancelAnimationFrame(explodeFrame);explodeFrame=0;}return applyExpand(value);}
  explodeSlider.addEventListener('input',()=>{userAdjustedCamera=true;const target=Number(explodeSlider.value),start=explode.get();if(explodeFrame)cancelAnimationFrame(explodeFrame);let began;
    const step=time=>{if(!active)return;if(began===undefined)began=time;const t=Math.min(1,(time-began)/180),ease=1-(1-t)**3;applyExpand(start+(target-start)*ease,false);explodeFrame=t<1?requestAnimationFrame(step):0;};explodeFrame=requestAnimationFrame(step);});
  function syncViaLayerVisibility(){
    const visibleCopper=copperPlan.layers.filter(layer=>layerInspection.visible(layer.name));
    for(const {mesh,span} of viaExplode){
      const layer=span.through?'through':span.from+'-'+span.to;
      mesh.visible=!mechanical&&objectVisibility.visible('vias',layer)&&visibleCopper.some(copper=>copper.z>=span.zMin&&copper.z<=span.zMax);
    }
  }
  let lastBareBoard=false;
  function applyLayerInspection(){
    const focused=layerInspection.get();
    if(focused||layerInspection.overview())flushPendingZones(entry=>layerInspection.visible(entry.layer));
    userAdjustedCamera=true;
    for(const [name,group]of copperGroups)group.visible=!mechanical&&layerInspection.visible(name);
    syncViaLayerVisibility();
    if(lastBareBoard!==layerInspection.board()){
      lastBareBoard=layerInspection.board();
      for(const face of silkscreen)face.setArtworkFilter(lastBareBoard||objectVisibility.mounting!=='all'?silkMountingVisible:null);
    }
    parts.visible=layerInspection.partsVisible();syncTraceResistance();
    syncLayerContext();if(selectionAppearanceReady)applyAppearance();renderer.shadowMap.needsUpdate=true;invalidate();
  }
  const inspectLabel=document.createElement('label'),inspectLayer=document.createElement('select');inspectLabel.append(document.createTextNode('Inspect layer'));inspectLayer.setAttribute('aria-label','Inspect saved copper layer');inspectLayer.title='Choose Copper + Silk to see the layer stack, or choose one copper layer to isolate it. Assembled board restores the opaque substrate.';
  for(const [value,label]of [['','Assembled board'],['board','Board'],['overview','Copper + Silk'],...copperPlan.layers.map(layer=>[layer.name,layer.name])]){const option=document.createElement('option');option.value=value;option.textContent=label;inspectLayer.append(option);}inspectLabel.append(inspectLayer);inspectLabel.hidden=mechanical;layerOptions.append(inspectLabel);inspectLayer.onchange=()=>{const preset=['overview','board'].includes(inspectLayer.value);layerInspection.setPreset(preset?inspectLayer.value:null);layerInspection.focus(preset?null:inspectLayer.value);applyLayerInspection();};
  const sidebarLayers=new Set([...copperPlan.byLayer.keys(),...copperGroups.keys(),'Edge.Cuts']);
  const internalLayerControls=[inspectLabel];
  function layerToggle(layer,label){
    const input=toggle(label,true,visible=>{layerInspection.setLayer(layer,visible);applyLayerInspection();});
    internalLayerControls.push(input.parentElement);
  }
  for(const name of explode.layers.filter(name=>!['F.Cu','B.Cu'].includes(name)))layerToggle(name,name);
  for(const [layer,label]of [['F.Cu','Front copper'],['B.Cu','Back copper'],['F.SilkS','Front silkscreen'],['B.SilkS','Back silkscreen']])if(sidebarLayers.has(layer))layerToggle(layer,label);
  function setLayerView({visibleLayers,focusedLayer,preset}){
    if(mechanical)return;
    for(const control of internalLayerControls)control.style.display='none';
    const focus=copperPlan.byLayer.has(focusedLayer)?focusedLayer:null;
    const focusChanged=focus!==layerInspection.get();
    const visibilityChanged=layerInspection.setVisibleLayers(visibleLayers);
    if(focusChanged)layerInspection.focus(focus);
    const presetChanged=layerInspection.setPreset(preset);
    if(focusChanged||visibilityChanged||presetChanged)applyLayerInspection();
  }
  const mountingToggles=new Map();
  if(typeof options.onMountingChange==='function'&&!mechanical){
    for(const kind of ['smd','tht']){
      const control=toggle(kind.toUpperCase(),true,checked=>{
        const other=kind==='smd'?'tht':'smd';
        const otherVisible=mountingToggles.get(other).checked;
        options.onMountingChange(checked?(otherVisible?'all':kind):(otherVisible?other:'none'));
      });
      mountingToggles.set(kind,control);
    }
  }
  toggle('Parts',true,visible=>{layerInspection.setParts(visible);applyLayerInspection();});
  toggle("Full net 3D", true, (enabled) => { fullNet3D=enabled;setSelection(externalSelection); });
  // Saved terminal annotations are deliberately visible through component
  // bodies, but only on the facing outer copper side. No geometry is modified.
  let showTerminalLabels=options.showNetNames===true;
  const terminalLabelStatus=document.createElement('p');terminalLabelStatus.className='quality-help';terminalLabelStatus.setAttribute('role','status');terminalLabelStatus.hidden=true;layerOptions.append(terminalLabelStatus);
  const terminalSurfaceZ=layer=>{const saved=copperPlan.byLayer.get(layer),sign=layer==='F.Cu'?1:-1;return (saved?.z??sign*(thickness/2-(saved?.thickness||.035)/2))+sign*((saved?.thickness||.035)/2+.0015)+explode.offset(layer);};
  const terminalSource={records:mechanical?[]:nativePads,world,top,bottom,surfaceZ:terminalSurfaceZ,layout:padLabels.layout,padVisible:padMountingVisible,padVisibilityKey:()=>objectVisibility.mounting,layerVisible:layer=>groupFor(layer).visible&&objectVisibility.visible('pads',layer)};
  const terminalAnnotations=createTerminalAnnotations(THREE,{scene,camera,host:canvasHost,...terminalSource,showNetNames:showTerminalLabels,showTerminalNumbers:options.showTerminalNumbers,onStatus:state=>{
    terminalLabelStatus.hidden=!(state.numbers||state.nets)||state.shown>0&&!state.overlap&&!state.budget&&!state.sourceOmitted;
    terminalLabelStatus.textContent=state.shown?`${state.shown} pad annotations shown${state.overlap?`; ${state.overlap} overlapping labels omitted`:''}${state.budget?`; ${state.budget} omitted by the label/texture budget`:''}${state.sourceOmitted?`; ${state.sourceOmitted} beyond the source-record limit`:''}.`:'Zoom in on the facing copper surface for readable saved pad annotations.';
  }});
  const terminalLabels=terminalAnnotations.group,terminalLabelController=createTerminalLabelController(terminalAnnotations,{enabled:()=>!mechanical&&!measuring,onNumbersChange:options.onTerminalNumbersChange,onNetNamesChange:options.onTerminalLabelsChange,onChange:syncTerminalToggles});
  const pinOneToggle=toggle('Pin 1 markers',showPinOneMarkers,visible=>{
    setPinOneMarkers(visible);
    options.onPinOneMarkersChange?.(visible);
  });
  pinOneToggle.title='Color the copper for pad 1, or ball A1 when a footprint has no numbered pad 1.';
  function setPinOneMarkers(visible){
    const next=Boolean(visible);
    if(next!==showPinOneMarkers){
      showPinOneMarkers=next;pinOneToggle.checked=next;applyAppearance();
    }
    return showPinOneMarkers;
  }
  const terminalNumbersToggle=toggle('Pad numbers (close zoom)',terminalAnnotations.getState().numbers,visible=>terminalLabelController.setNumbers(visible,{notify:true}));
  const terminalLabelsToggle=toggle('Net names (close zoom)',showTerminalLabels,visible=>terminalLabelController.setNets(visible,{notify:true}));
  terminalNumbersToggle.title='Saved pad numbers, including BGA names such as A1, are annotations visible through component bodies. Up to 1024 readable, nonoverlapping labels are shown within a bounded texture budget.';
  terminalLabelsToggle.title='Saved net names are annotations visible through component bodies on the facing copper side. Zoom in for readable labels.';
  function syncTerminalToggles(state=terminalAnnotations.getState()){showTerminalLabels=state.nets;terminalNumbersToggle.checked=state.numbers;terminalLabelsToggle.checked=state.nets;terminalLabels.visible=!mechanical&&!measuring&&(state.numbers||state.nets);probeRegistry.forEach(probe=>{probe.setTerminalNumbers?.(state.numbers);probe.setTerminalLabels?.(state.nets);});invalidate();}
  function setTerminalLabels(visible){return terminalLabelController.setNets(visible);}
  function setTerminalNumbers(visible){return terminalLabelController.setNumbers(visible);}

  fit();

  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const measurementSession=new MeasurementSession();let measuring=false,measurementUnit='mm';
  const measurementPanel=document.createElement('section');measurementPanel.className='measurement-panel';measurementPanel.hidden=true;measurementPanel.setAttribute('aria-label','3D surface measurement');
  const measurementHeading=document.createElement('div');measurementHeading.className='measurement-heading';
  const measurementTitle=document.createElement('strong');measurementTitle.textContent='Surface distance';
  const measurementUnits=document.createElement('select');measurementUnits.setAttribute('aria-label','3D measurement units');for(const unit of ['mm','mil']){const option=document.createElement('option');option.value=unit;option.textContent=unit;measurementUnits.append(option);}
  const measurementExit=document.createElement('button');measurementExit.type='button';measurementExit.textContent='Done';measurementExit.title='Exit measurement mode';measurementExit.onclick=()=>setMeasurementMode(false);
  measurementHeading.append(measurementTitle,measurementUnits,measurementExit);
  const measurementSnap=document.createElement('select'),measurementFilter=document.createElement('select'),measurementSelection=document.createElement('div');measurementSelection.className='measurement-tools';measurementSnap.setAttribute('aria-label','3D measurement snap');measurementFilter.setAttribute('aria-label','3D measurement selection filter');
  for(const [value,label]of [['surface','Surface'],['edges','Snap to edges'],['corners','Snap to corners']]){const option=document.createElement('option');option.value=value;option.textContent=label;measurementSnap.append(option);}
  for(const [value,label]of [['all','All geometry'],['board','Board outline/body'],['models','Component models'],['pads','Pads'],['tracks','Tracks'],['vias','Vias']]){const option=document.createElement('option');option.value=value;option.textContent=label;measurementFilter.append(option);}measurementSelection.append(measurementSnap,measurementFilter);
  measurementSnap.value='edges';
  const measurementEdges=new WeakMap(),measurementRay=new THREE.Raycaster();
  let measurementTouch=null,measurementTouchDrag=null,measurementHover=null,measurementPointer=null,measurementPreviewTimer=null;
  const measurementPointers=new Set();
  const measurementLens=document.createElement('canvas');measurementLens.width=measurementLens.height=240;measurementLens.className='measurement-label';measurementLens.hidden=true;measurementLens.setAttribute('aria-label','3D measurement magnifier');measurementLens.style.cssText='width:120px;height:120px;position:absolute;right:12px;top:50px;left:auto;pointer-events:none;border-radius:50%;z-index:8;padding:0';stage.append(measurementLens);
  function drawMeasurementLens(){if(!measuring||!measurementTouch){measurementLens.hidden=true;return;}const rect=renderer.domElement.getBoundingClientRect(),x=measurementTouch.x-rect.left,y=measurementTouch.y-rect.top;measurementLens.hidden=false;const ctx=measurementLens.getContext('2d');if(!ctx)return;const ratioX=renderer.domElement.width/rect.width,ratioY=renderer.domElement.height/rect.height;ctx.clearRect(0,0,240,240);ctx.drawImage(renderer.domElement,(x-20)*ratioX,(y-20)*ratioY,40*ratioX,40*ratioY,0,0,240,240);ctx.strokeStyle='#ffcf66';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(110,120);ctx.lineTo(130,120);ctx.moveTo(120,110);ctx.lineTo(120,130);ctx.stroke();}

  const measurementOutput=document.createElement('output');measurementOutput.setAttribute('aria-live','polite');
  const measurementStatus=document.createElement('p');measurementStatus.setAttribute('role','status');
  const measurementDelta=document.createElement('small'),measurementDisclaimer=document.createElement('small');measurementDisclaimer.textContent='Model surfaces · footprint stand-ins are approximate.';
  const measurementTools=document.createElement('div');measurementTools.className='measurement-tools';
  const measurementHistory=document.createElement('select');measurementHistory.setAttribute('aria-label','Recent 3D measurements');
  const measurementClear=document.createElement('button');measurementClear.type='button';measurementClear.textContent='Clear';measurementClear.title='Clear all 3D measurements';measurementClear.onclick=clearMeasurements;
  measurementTools.append(measurementHistory,measurementClear);measurementPanel.append(measurementHeading,measurementSelection,measurementOutput,measurementStatus,measurementDelta,measurementTools,measurementDisclaimer);stage.append(measurementPanel);
  const measurementLabel=document.createElement('div');measurementLabel.className='measurement-label';measurementLabel.hidden=true;measurementLabel.setAttribute('aria-hidden','true');stage.append(measurementLabel);
  const measureGroup=new THREE.Group();measureGroup.visible=false;scene.add(measureGroup);
  const snapTarget=document.createElement('div');snapTarget.className='snap-target';snapTarget.hidden=true;snapTarget.setAttribute('aria-hidden','true');stage.append(snapTarget);
  const snapPlaceholder=new THREE.BufferGeometry();
  const snapLineGeometry=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array(6),3));
  const snapLine=new THREE.Line(snapLineGeometry,new THREE.LineBasicMaterial({color:0x65e6ff,depthTest:false,depthWrite:false,toneMapped:false}));
  snapLine.visible=false;snapLine.frustumCulled=false;snapLine.renderOrder=203;scene.add(snapLine);
  const snapTint=new THREE.Mesh(snapPlaceholder,new THREE.MeshBasicMaterial({color:0x65e6ff,transparent:true,opacity:.32,depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-8,side:THREE.DoubleSide}));
  snapTint.matrixAutoUpdate=false;snapTint.frustumCulled=false;snapTint.visible=false;snapTint.renderOrder=200;scene.add(snapTint);
  const measureGeometry=new THREE.BufferGeometry();measureGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(6),3));
  const measureMaterial=new THREE.LineBasicMaterial({color:0xffd37a,transparent:true,opacity:.95,depthTest:false,depthWrite:false,toneMapped:false});
  const measureLine=new THREE.Line(measureGeometry,measureMaterial);measureLine.frustumCulled=false;measureLine.renderOrder=201;measureGroup.add(measureLine);
  const markerGeometry=new THREE.SphereGeometry(1,12,8),markerMaterial=new THREE.MeshBasicMaterial({color:0xffd37a,transparent:true,opacity:.95,depthTest:false,depthWrite:false,toneMapped:false});
  const measureMarkers=[new THREE.Mesh(markerGeometry,markerMaterial),new THREE.Mesh(markerGeometry,markerMaterial)];for(const marker of measureMarkers){marker.renderOrder=202;measureGroup.add(marker);}
  const toWorld=point=>new THREE.Vector3(point.x-centerX,centerY-point.y,point.z);
  function updateMeasurementPanel(message){
    const current=measurementSession.selected,pending=measurementSession.pending;
    measurementOutput.textContent=current?(current.approximate?'≈ ':'')+distanceLabel(current.distance,measurementUnit):'—';
    measurementStatus.textContent=message||(pending?'Choose the second surface point.':current?'Choose a point to start another measurement.':'Choose the first surface point.');
    const signed=value=>(measurementUnit==='mil'?value/.0254:value).toFixed(measurementUnit==='mil'?2:3);
    measurementDelta.textContent=current?`ΔX ${signed(current.delta.x)} · ΔY ${signed(current.delta.y)} · ΔZ ${signed(current.delta.z)} ${measurementUnit}`:'';
    measurementHistory.replaceChildren();const prompt=document.createElement('option');prompt.value='';prompt.textContent=measurementSession.records.length?'Recent measurements':'No measurements yet';measurementHistory.append(prompt);
    for(const record of measurementSession.records){const option=document.createElement('option');option.value=String(record.id);option.textContent=`#${record.id} · ${record.approximate?'≈ ':''}${distanceLabel(record.distance,measurementUnit)}`;measurementHistory.append(option);}measurementHistory.value=current?String(current.id):'';measurementHistory.disabled=!measurementSession.records.length;
    measurementLabel.textContent=current?(current.approximate?'≈ ':'')+distanceLabel(current.distance,measurementUnit):'';
    updateMeasurementGraphics();invalidate();
  }
  function updateMeasurementGraphics(){
    camera.updateMatrixWorld();
    const current=measurementSession.selected,pending=measurementSession.pending;
    const hover=measuring?measurementHover:null;
    const point=hover?.point.clone().project(camera);
    snapTarget.hidden=!point||Math.abs(point.x)>1||Math.abs(point.y)>1||Math.abs(point.z)>1;
    if(!snapTarget.hidden){snapTarget.style.left=(point.x+1)*canvasHost.clientWidth/2+'px';snapTarget.style.top=(1-point.y)*canvasHost.clientHeight/2+'px';snapTarget.dataset.kind=hover.kind;}
    snapLine.visible=!snapTarget.hidden&&Boolean(hover.edge);
    if(snapLine.visible){
      const positions=snapLineGeometry.getAttribute('position');
      hover.edge.forEach((p,i)=>positions.setXYZ(i,p.x,p.y,p.z));positions.needsUpdate=true;
    }
    snapTint.visible=!snapTarget.hidden&&hover.object!==substrate&&hover.kind!=='surface';
    if(snapTint.visible){
      snapTint.geometry=hover.object.geometry;
      snapTint.matrix.copy(hover.matrix);snapTint.matrixWorldNeedsUpdate=true;
    }else snapTint.geometry=snapPlaceholder;
    measureGroup.visible=measuring&&Boolean(current||pending);measurementLabel.hidden=!measuring||!current;
    if(!measureGroup.visible)return;const from=toWorld(current?.from||pending),to=current?toWorld(current.to):hover?.point;measureMarkers[0].position.copy(from);measureMarkers[1].visible=Boolean(to);measureLine.visible=Boolean(to);
    if(to){measureMarkers[1].position.copy(to);const positions=measureGeometry.getAttribute('position');positions.setXYZ(0,from.x,from.y,from.z);positions.setXYZ(1,to.x,to.y,to.z);positions.needsUpdate=true;
      const center=from.clone().add(to).multiplyScalar(.5).project(camera);measurementLabel.hidden=center.z<-1||center.z>1;
      measurementLabel.style.left=Math.max(8,Math.min(canvasHost.clientWidth-measurementLabel.offsetWidth-8,(center.x+1)*canvasHost.clientWidth/2+8))+'px';measurementLabel.style.top=Math.max(8,Math.min(canvasHost.clientHeight-measurementLabel.offsetHeight-8,(1-center.y)*canvasHost.clientHeight/2-24))+'px';
    }
    for(const marker of measureMarkers){const viewportHeight=camera.isOrthographicCamera?(camera.top-camera.bottom)/camera.zoom:camera.position.distanceTo(marker.position)*2*Math.tan(camera.fov*Math.PI/360);const radius=Math.max(.005,viewportHeight/Math.max(1,canvasHost.clientHeight)*3.5);marker.scale.setScalar(radius);}
  }
  function setMeasurementMode(enabled){if(!active)return false;if(enabled&&flex?.enabled)flex.close();measuring=Boolean(enabled);host.dataset.measuring=String(measuring);measureButton.setAttribute('aria-pressed',String(measuring));measurementPanel.hidden=!measuring;if(!measuring){measurementSession.pending=null;measurementTouch=null;measurementTouchDrag=null;measurementPointers.clear();controls.enabled=true;measurementLens.hidden=true;clearMeasurementPreview();}updateMeasurementPanel();options.onMeasurementMode?.(measuring);return measuring;}
  function clearMeasurements(){measurementSession.clear();clearMeasurementPreview();updateMeasurementPanel();options.onMeasurement?.(null);}
  for(const select of [measurementFilter,measurementSnap])select.onchange=()=>{
    measurementHover=null;updateMeasurementPanel();if(measurementPointer)queueMeasurementPreview(measurementPointer);
  };
  measurementUnits.onchange=()=>{measurementUnit=measurementUnits.value==='mil'?'mil':'mm';updateMeasurementPanel();};
  measurementHistory.onchange=()=>{const record=measurementSession.replay(measurementHistory.value);if(record){updateMeasurementPanel();options.onMeasurement?.(record);}};
  const escapeMeasurement=event=>{if(event.key==='Escape'&&measuring){event.preventDefault();event.stopPropagation();setMeasurementMode(false);measureButton.focus();}};
  shadow.addEventListener('keydown',escapeMeasurement);
  // Lazily precompute center-snap targets for holes, drills, vias, and pads ONLY when Measure is used
  let centerSnapTargets=null;
  const centerSnapTmp=new THREE.Vector3();
  function getCenterSnapTargets(){
    if(centerSnapTargets)return centerSnapTargets;
    centerSnapTargets=[];
    const seen=new Set();
    const pushTarget=(at,z,kind,priority)=>{
      if(!Array.isArray(at)||!Number.isFinite(at[0])||!Number.isFinite(at[1]))return;
      const [wx,wy]=world(at);
      const k=`${Math.round(wx*200)}:${Math.round(wy*200)}:${Math.round(z*100)}:${kind}`;
      if(seen.has(k))return;seen.add(k);
      centerSnapTargets.push({wx,wy,z,kind,priority});
    };
    for(const via of board.vias||[]){
      if(!via?.at)continue;
      const span=copperPlan.viaSpans?.get(via.id);
      const zTop=(copperPlan.byLayer?.get(span?.from||'F.Cu')?.z??top)+0.015;
      const zBot=(copperPlan.byLayer?.get(span?.to||'B.Cu')?.z??bottom)-0.015;
      pushTarget(via.at,zTop,'via center',0);
      if(Math.abs(zTop-zBot)>0.05)pushTarget(via.at,zBot,'via center',0);
    }
    for(const pad of nativePads||[]){
      if(!pad?.at)continue;
      const hasDrill=(pad.drill>0)||(pad.drillWidth>0)||pad.nativeType==='np_thru_hole'||pad.nativeType==='thru_hole';
      if(hasDrill){
        pushTarget(pad.at,top+0.015,'hole center',0);
        pushTarget(pad.at,bottom-0.015,'hole center',0);
      }else{
        const isBack=Array.isArray(pad.layers)&&pad.layers.length&&pad.layers.every(l=>String(l).startsWith('B.'));
        const z=isBack?(bottom-0.015):(top+0.015);
        pushTarget(pad.at,z,pad.shape==='circle'?'circle center':'pad center',1);
      }
    }
    return centerSnapTargets;
  }
  function measurementCategory(object){
    if(object===substrate)return 'board';
    return measurementCategories.get(object)||'models';
  }
  function measurementPoint(event){
    const rect=renderer.domElement.getBoundingClientRect();
    if(rect.width<=0||rect.height<=0)return null;
    const coords={x:event.clientX-rect.left,y:event.clientY-rect.top},mode=measurementSnap.value,filter=measurementFilter.value;
    const tolerance=event.pointerType==='touch'?20:14;
    camera.updateMatrixWorld();
    const visible=pickables.filter(item=>{for(let node=item;node;node=node.parent)if(!node.visible)return false;return true;});
    const cast=(x,y,objects=visible)=>{
      measurementRay.setFromCamera({x:x/rect.width*2-1,y:1-y/rect.height*2},camera);
      return measurementRay.intersectObjects(objects,false)[0];
    };
    const eligible=hit=>hit&&(filter==='all'||measurementCategory(hit.object)===filter);
    const hit=cast(coords.x,coords.y);
    const base=(entry,point,kind,matrix)=>({point,kind,matrix,object:entry.object,approximate:entry.object===componentMesh});
    if(mode==='surface')return eligible(hit)?base(hit,hit.point,'surface'):null;
    const project=p=>{
      const clip=new THREE.Vector4(p.x,p.y,p.z,1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      return clip.w>0?{x:(clip.x/clip.w+1)*rect.width/2,y:(1-clip.y/clip.w)*rect.height/2,z:clip.z/clip.w,w:clip.w}:null;
    };
    // Priority snap to hole, via, circle, and pad centers
    if(filter==='all'||filter==='board'){
      const targets=getCenterSnapTargets();
      let bestCenter=null,bestDist=tolerance,bestPri=Infinity;
      const expTop=explode?.offset?.('F.Cu')||0,expBot=explode?.offset?.('B.Cu')||0;
      for(let i=0;i<targets.length;i++){
        const t=targets[i];
        const zOff=t.z>=0?expTop:expBot;
        centerSnapTmp.set(t.wx,t.wy,t.z+zOff);
        const sc=project(centerSnapTmp);
        if(!sc)continue;
        const d=Math.hypot(sc.x-coords.x,sc.y-coords.y);
        if(d<=tolerance&&(t.priority<bestPri||(t.priority===bestPri&&d<bestDist))){
          bestCenter={point:centerSnapTmp.clone(),kind:t.kind,screen:sc,distance:d};
          bestDist=d;bestPri=t.priority;
        }
      }
      if(bestCenter){
        const first=cast(bestCenter.screen.x,bestCenter.screen.y);
        const camDist=camera.isOrthographicCamera?Infinity:measurementRay.ray.origin.distanceTo(bestCenter.point);
        if(!first||first.object===substrate||first.distance+Math.max(.08,camDist*.002)>=camDist){
          return {point:bestCenter.point,kind:bestCenter.kind,object:substrate,approximate:false,distance:bestCenter.distance};
        }
      }
    }
    const processed=new Map();
    function snap(entry){
      if(!eligible(entry))return null;
      let instances=processed.get(entry.object);
      if(!instances)processed.set(entry.object,instances=new Set());
      if(instances.has(entry.instanceId))return null;
      instances.add(entry.instanceId);
      const geometry=entry.object.geometry,positions=geometry?.getAttribute('position');
      if(!positions||(entry.object!==substrate&&positions.count>200000))return null;
      let segments=measurementEdges.get(geometry);
      if(!segments){
        const wire=entry.object===substrate?null:new THREE.EdgesGeometry(geometry,25);
        const points=(wire||edges.geometry).getAttribute('position');segments=[];
        for(let i=0;i+1<points.count;i+=2)segments.push([new THREE.Vector3().fromBufferAttribute(points,i),new THREE.Vector3().fromBufferAttribute(points,i+1)]);
        wire?.dispose();measurementEdges.set(geometry,segments);
      }
      const matrix=entry.object.matrixWorld.clone();
      if(Number.isInteger(entry.instanceId)){const instance=new THREE.Matrix4();entry.object.getMatrixAt(entry.instanceId,instance);matrix.multiply(instance);}
      let candidates=segments;
      if(entry.object===substrate){
        const z=camera.isOrthographicCamera?(camera.top-camera.bottom)/camera.zoom:camera.position.distanceTo(entry.point)*2*Math.tan(camera.fov*Math.PI/360);
        const range=Math.max(.05,4*z*tolerance/rect.height);
        const local=entry.point.clone().applyMatrix4(matrix.clone().invert());
        candidates=segments.filter(([a,b])=>Math.min(a.x,b.x)<=local.x+range&&Math.max(a.x,b.x)>=local.x-range&&Math.min(a.y,b.y)<=local.y+range&&Math.max(a.y,b.y)>=local.y-range);
      }
      const transformed=candidates.slice(0,10000).map(segment=>segment.map(point=>point.clone().applyMatrix4(matrix)));
      const result=snapProjectedEdges(coords,transformed,project,{mode,tolerance});
      if(!result)return null;
      const point=new THREE.Vector3(result.point.x,result.point.y,result.point.z),first=cast(result.screen.x,result.screen.y);
      // A silhouette ray may miss the exact shared edge. Only a surface
      // strictly in front of the candidate makes the feature invisible.
      if(first&&first.distance+Math.max(.003,camera.position.distanceTo(point)*.00008)<measurementRay.ray.origin.distanceTo(point))return null;
      return {...base(entry,point,result.kind,matrix),distance:result.distance,edge:result.edge};
    }
    const central=snap(hit);
    if(central)return central;
    if(!eligible(hit)){
      let best=null;
      for(const [x,y] of [[-1,0],[1,0],[0,-1],[0,1],[-.7,-.7],[-.7,.7],[.7,-.7],[.7,.7]]){
        const candidate=snap(cast(coords.x+x*tolerance,coords.y+y*tolerance));
        if(candidate&&(!best||candidate.distance<best.distance))best=candidate;
      }
      if(best)return best;
    }
    return eligible(hit)?base(hit,hit.point,'surface'):null;
  }
  function clearMeasurementPreview(){
    clearTimeout(measurementPreviewTimer);measurementPreviewTimer=null;measurementPointer=null;measurementHover=null;
    invalidate();
  }
  function queueMeasurementPreview(event){
    measurementPointer={clientX:event.clientX,clientY:event.clientY,pointerType:event.pointerType};
    if(measurementPreviewTimer!==null)return;
    measurementPreviewTimer=setTimeout(()=>{
      measurementPreviewTimer=null;if(!measuring||!measurementPointer)return;
      measurementHover=measurementPoint(measurementPointer);
      const step=measurementSession.pending?'Choose the second point.':'Choose the first point.';
      const target=measurementHover?.kind==='hole center'?'Hole center snapped':measurementHover?.kind==='via center'?'Via center snapped':measurementHover?.kind==='circle center'?'Circle center snapped':measurementHover?.kind==='pad center'?'Pad center snapped':measurementHover?.kind==='mesh vertex'?'Corner snapped':measurementHover?.kind==='mesh edge'?'Edge snapped':measurementHover?'Surface point':'Move over visible geometry';
      measurementStatus.textContent=target+' · '+step;updateMeasurementGraphics();invalidate();
    },48);
  }
  function measureSurface(event){
    clearTimeout(measurementPreviewTimer);measurementPreviewTimer=null;measurementPointer=null;
    const hit=measurementPoint(event);
    if(!hit){updateMeasurementPanel('No visible target. Try another point or change the geometry filter.');return;}
    measurementHover=hit;
    const result=measurementSession.add({x:hit.point.x+centerX,y:centerY-hit.point.y,z:hit.point.z,approximate:hit.approximate});
    const target=hit.kind==='hole center'?'Hole center':hit.kind==='via center'?'Via center':hit.kind==='circle center'?'Circle center':hit.kind==='pad center'?'Pad center':hit.kind==='mesh vertex'?'Corner':hit.kind==='mesh edge'?'Edge':'Surface point';
    updateMeasurementPanel(target+' selected. '+(measurementSession.pending?'Choose the second point.':'Measurement complete.'));
    if(result?.distance!==undefined)options.onMeasurement?.(result);
  }
  let selected = null;
  let selectionDim=true,selectionPartFocus=false;
  rememberProbeResources(boardGroup);
  const selectionAppearance=createSelectionAppearance(THREE,()=>{const objects=[];boardGroup.traverse(object=>{if(object.material)objects.push(object);});return objects;});
  selectionAppearanceReady=true;
  const selectionManagedExternally=options.selectionManagedExternally&&typeof options.onSelect==='function';
  const selectionGeometry=createSelectionGeometry(THREE,{scene,objects:()=>pickables,limit:2000,dark:initialDark});
  const footprintFocus=createFootprintFocus(THREE,{scene,board,world,dark:initialDark,LineSegments2,LineSegmentsGeometry,LineMaterial,
    surfaceZ:side=>terminalSurfaceZ(side+'.Cu')+(side==='B'?-.04:.04)});
  let externalSelection = {},netHighlightColor='layer';
  const selectionNotice = document.createElement('div'); selectionNotice.className = 'hint'; selectionNotice.style.bottom = '42px'; selectionNotice.hidden = true; stage.append(selectionNotice);
  function setSelection(selection = {}, partFocus = selectionPartFocus) {
    graphicsHealth.invalidate();invalidate();
    if(mechanical){externalSelection={};netInspection.update({},false);netInspection.group.visible=false;selectionAppearance.restore();selectionGeometry.clear();footprintFocus.clear();selectionNotice.hidden=true;return {highlighted:0,matched:0,limited:false,mechanical:true};}
    externalSelection = selection || {};
    selectionPartFocus=partFocus;
    const matches = selectionMatcher(externalSelection, board),netNames=selectionNetNames(externalSelection,board);
    const netState=netInspection.update(externalSelection,fullNet3D);explode.overlay(netInspection.group);
    netInspectionHelp.hidden=!netState.active;
    netInspectionHelp.textContent='Full net 3D reveals saved copper on all layers, including hidden layers, with '+(selectionDim?'translucent grey':'original-color')+' context. '+netState.warnings.slice(0,2).join(' ');
    netInspectionHelp.title=netState.warnings.join('\n');
    const selRefs=Array.isArray(externalSelection.references)?externalSelection.references:(externalSelection.reference?[externalSelection.reference]:[]);
    if(netState.active){
      lastSelectionHint='Net · '+netState.nets.join(', ')+' · '+netState.tracks+' tracks · '+netState.vias+' vias'+(netState.omitted?' · '+netState.omitted+' omitted':'');
    }else if(selRefs.length){
      const firstComp=(board.components||[]).find(c=>c.reference===selRefs[0]);
      if(firstComp){
        const posStr=Array.isArray(firstComp.at)?`(${firstComp.at[0].toFixed(2)}, ${firstComp.at[1].toFixed(2)} mm)`:'';
        const fpShort=firstComp.footprint?String(firstComp.footprint).split(':').pop():'';
        const bits=[firstComp.reference,firstComp.value,fpShort,firstComp.layer||(firstComp.side==='back'?'B.Cu':'F.Cu'),posStr].filter(Boolean);
        lastSelectionHint='Part · '+bits.join(' · ')+(selRefs.length>1?` (+${selRefs.length-1} more)`:'');
      }else{
        lastSelectionHint='Selected · '+selRefs.slice(0,4).join(', ')+(selRefs.length>4?` (+${selRefs.length-4})`:'');
      }
    }else if(netNames.size){
      lastSelectionHint='Net · '+[...netNames].slice(0,4).join(', ')+(netNames.size>4?` (+${netNames.size-4})`:'');
    }else{
      lastSelectionHint='';
    }
    updateContextHint();
    if(netState.active){
      selectionGeometry.clear();footprintFocus.clear();
      selectionNotice.hidden=!netState.omitted;selectionNotice.style.display=netState.omitted?'block':'none';
      selectionNotice.textContent=netState.omitted+' selected primitives omitted; see Display for geometry notes.';
      selectionAppearance.update(matches,selectionDim,{translucent:selectionDim});
      const visible=netState.tracks+netState.pads+netState.vias+netState.platedPads+netState.fills+netState.boundaries;
      return {highlighted:visible,matched:visible,limited:netState.omitted>0||netState.sourceLimited,fullNet3D:true};
    }
    const netContext=netNames.size>0;
    let footprintOutlines=0;
    if(partFocus&&!netContext&&layerInspection.partsVisible()){
      footprintOutlines=footprintFocus.update(matches,(index,part)=>!loadedModelIndexes.has(index)&&
        layerInspection.visible(part.layer)&&objectVisibility.visible('footprints',part.layer,part.footprintMounting??'unknown'));
    }else footprintFocus.clear();
    const state=selectionGeometry.update(matches,{colorForRecord:netHighlightColor==='layer'&&!footprintOutlines?record=>record?.layer?layerThreeColor(record.layer):null:null});
    selectionNotice.hidden=!state.limited;selectionNotice.textContent=`Showing ${state.highlighted} of ${state.matched} selected source meshes`;selectionNotice.style.display=state.limited?'block':'none';
    selectionAppearance.update(matches,(state.matched>0||footprintOutlines>0)&&(netContext?selectionDim:partFocus),
      {netContext,partFocus,...(footprintOutlines?{footprintFocus:true}:{})});
    return footprintOutlines?{...state,footprintOutlines}:state;
  }
  function updateNetHighlightColor(value){
    const next=value==='layer'?'layer':'accent';
    if(next===netHighlightColor)return false;
    netHighlightColor=next;
    netInspection.setColorMode(next);
    probeRegistry.forEach(probe=>probe.setNetHighlightColor?.(next));
    return true;
  }
  function clearSelection() {
    selected = null; inspector.hidden = true; menu.hidden = true; selectionGeometry.clear();footprintFocus.clear();
    if(!selectionManagedExternally)setSelection({},false);
    options.onSelect?.(null);
  }
  function select(record, point, object, instanceId, gesture) {
    if(mechanical)return;
    const mode=options.getSelectionMode?.()||selectionMode;
    if(!selectionManagedExternally){
      const part=record.type==='Component'||typeof record.library==='string'||
        (!gesture?.individual&&mode==='part'&&componentIndexes.has(record.ref));
      const net=!gesture?.individual&&record.net&&(mode==='net'||!part&&mode==='all');
      setSelection(net?{netNames:[record.net]}:part?{references:[record.ref]}:{uuids:[record.uuid||record.id]},!net&&part);
    }
    selected = { record, point: point.clone() };
    options.onSelect?.(record,gesture);
    if(options.externalInspector)return;
    inspector.replaceChildren();
    const heading = document.createElement("h2"); heading.textContent = record.ref || record.name || record.type || "Board object";
    const list = document.createElement("dl");
    for (const [label, value] of Object.entries({ Type: record.type || (record.ref ? "Component" : "Copper"),
      Reference: record.ref, Value: record.value, Layer: record.layer || record.layers?.join(", "), Net: record.net,
      Model: record.modelPath || record.modelPaths?.join(", ") })) {
      if (value == null || value === "") continue;
      const term = document.createElement("dt"), desc = document.createElement("dd");
      term.textContent = label; desc.textContent = String(value); list.append(term, desc);
    }
    inspector.append(heading, list); inspector.hidden = Boolean(options.externalInspector);
  }
  function pick(event,clearOnMiss=true) {
    if(flex?.enabled)return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    if(measuring){measureSurface(event);return;}
    if (analysisOverlay?.mesh.visible) {
      const result = analysisOverlay.sample(raycaster.intersectObject(analysisOverlay.mesh, false)[0]);
      if (result) { options.onAnalysisProbe?.(result); return; }
    }
    const individual=Boolean(event.shiftKey&&!event.ctrlKey&&!event.metaKey);
    const result=pickAtRay(individual?'object':options.getSelectionMode?.()||selectionMode);
    if(!result){if(clearOnMiss)clearSelection();return;}
    const {hit,record}=result;
    select(record,hit.point,hit.object,hit.instanceId,{individual});
  }
  let pointerInside=false;
  function netAtPointer(){
    if(!active||!pointerInside||measuring)return null;
    raycaster.setFromCamera(pointer,camera);
    return pickAtRay('net')?.record||null;
  }
  function pickAtRay(mode){
    const visible=item=>{for(let node=item;node;node=node.parent)if(!node.visible)return false;return true;};
    return pickSavedGeometry(raycaster,pickables.filter(mesh=>visible(mesh)&&(explode.get()===0||mesh!==substrate)),netInspection.group.children.filter(visible),mode);
  }
  let analysisHoverFrame=0,analysisHoverPointer=null;
  function clearAnalysisHover(){if(analysisHoverFrame){cancelAnimationFrame(analysisHoverFrame);analysisHoverFrame=0;}analysisHoverPointer=null;}
  renderer.domElement.addEventListener('pointerleave',()=>{pointerInside=false;if(measuring)clearMeasurementPreview();hideTraceSnap();clearAnalysisHover();});
  let selectionMode = 'all';
  const hold = holdGesture(event => contextMenu(event));
  const gesture=selectionGesture({onPick:pick,onContextMenu:contextMenu,isHeld:()=>hold.isHeld()});
  const onZoomWheel=event=>{
    if(!active||contextLost||!controls.enabled||!controls.enableZoom||cameraMoving)return;
    if(!wheelPreview)cachedCanvasRect=renderer.domElement.getBoundingClientRect();
    if(!wheelZoom.add(event,canvasHost.clientHeight))return;
    event.preventDefault();event.stopImmediatePropagation();
    userAdjustedCamera=true;cameraSettling=true;wheelPreview=true;
    clearTimeout(motionSettleTimer);motionSettleTimer=null;
    if(measuring)clearMeasurementPreview();
    hideTraceSnap();clearAnalysisHover();
    invalidate();
  };
  renderer.domElement.addEventListener('wheel',onZoomWheel,{capture:true,passive:false});
  const measurementTouchCapture=event=>{if(measuring&&event.pointerType==='touch'&&measurementPointers.size)controls.enabled=true;};renderer.domElement.addEventListener('pointerdown',measurementTouchCapture,true);
  renderer.domElement.addEventListener("pointerdown", (event) => { hideTraceSnap(); clearAnalysisHover(); gesture.down(event); if(!measuring)hold.down(event); menu.hidden = true;if(measuring&&event.pointerType==='touch'){measurementPointers.add(event.pointerId);measurementTouchDrag=measurementPointers.size===1?event.pointerId:null;controls.enabled=measurementPointers.size!==1;measurementTouch={x:event.clientX,y:event.clientY};invalidate();} });
  renderer.domElement.addEventListener("pointermove", event => {
    pointerInside=true;const rect=cachedCanvasRect||renderer.domElement.getBoundingClientRect();pointer.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
    gesture.move(event); hold.move(event);
    if(measuring){
      if(event.buttons===0||event.pointerType==='touch'&&measurementPointers.size===1)queueMeasurementPreview(event);
      else if(measurementPointer||measurementHover)clearMeasurementPreview();
    }
    if(measuring&&event.pointerType==='touch'){measurementTouch={x:event.clientX,y:event.clientY};invalidate();}
    if(flex?.enabled)return;
    if (analysisOverlay && options.onAnalysisHover && !cameraMoving && !wheelPreview && !measuring && event.buttons === 0) {
      analysisHoverPointer={x:pointer.x,y:pointer.y};
      if(!analysisHoverFrame){
        analysisHoverFrame=requestAnimationFrame(()=>{
          analysisHoverFrame=0;
          if(!active||!analysisOverlay||!analysisHoverPointer||cameraMoving||wheelPreview||measuring)return;
          raycaster.setFromCamera(analysisHoverPointer,camera);
          options.onAnalysisHover(analysisOverlay.mesh.visible?analysisOverlay.sample(raycaster.intersectObject(analysisOverlay.mesh,false)[0]):null);
        });
      }
    }
    if (traceSnapSamples.length && (traceElevationEnabled || traceResistanceOverlays.length) && !cameraMoving && !wheelPreview && !measuring && event.buttons === 0) {
      queueTraceSnap(event);
    } else if (traceSnapGroup.visible) {
      hideTraceSnap();
    }
  });
  renderer.domElement.addEventListener("pointercancel", event => { gesture.cancel(event); hold.up(event);if(measuring)clearMeasurementPreview();measurementPointers.delete(event.pointerId);measurementTouchDrag=null;controls.enabled=true;measurementTouch=null;measurementLens.hidden=true; });
  renderer.domElement.addEventListener("pointerup", (event) => {
    hold.up(event);gesture.up(event,{select:!dcProbeMode&&!(measuring&&event.pointerType==='touch')});
    if(measuring&&event.pointerType==='touch'){if(measurementTouchDrag===event.pointerId&&measurementPointers.size===1)pick(event);measurementPointers.delete(event.pointerId);measurementTouchDrag=null;controls.enabled=true;}measurementTouch=null;measurementLens.hidden=true;
  });
  function contextMenu(event) {
    if(dcProbeMode||flex?.enabled){event.preventDefault?.();return;}
    event.preventDefault?.();if(measuring)return;pick(event,false);
    if (typeof options.onContextMenu === "function") {
      menu.hidden = true;
      options.onContextMenu(selected?.record || null, event, {
        focus: selected ? () => { controls.target.copy(selected.point); controls.update(); } : null,
        point: selected?.point || null
      });
      return;
    }
    if (!selected) return;
    menu.replaceChildren();
    const header = document.createElement("div");
    header.style.cssText = "padding:6px 10px;border-bottom:1px solid var(--border);margin-bottom:4px";
    const title = document.createElement("strong");
    title.style.cssText = "display:block;font-size:12px;color:var(--ink)";
    title.textContent = selected.record.ref || selected.record.name || "Object";
    header.append(title);
    if (selected.record.value || selected.record.net || selected.record.layer) {
      const sub = document.createElement("small");
      sub.style.cssText = "display:block;font-size:10px;color:var(--muted)";
      sub.textContent = [selected.record.value, selected.record.net, selected.record.layer].filter(Boolean).join(" · ");
      header.append(sub);
    }
    menu.append(header);
    const actions = [["Focus in 3D", () => { controls.target.copy(selected.point); controls.update(); }],
      ["Copy reference", () => navigator.clipboard.writeText(selected.record.ref || selected.record.name || "")]];
    if (typeof options.onInspect === "function") actions.unshift(["Inspect properties", () => options.onInspect(selected.record)]);
    if (typeof options.onComment === "function") actions.push(["Comment on object", () => options.onComment(selected.record)]);
    for (const [label, handler] of actions) {
      const button = document.createElement("button"); button.textContent = label; button.type = "button";
      button.addEventListener("click", () => { handler(); menu.hidden = true; }); menu.append(button);
    }
    const rect = stage.getBoundingClientRect();
    menu.hidden = false;
    menu.style.maxWidth = "calc(100% - 16px)"; menu.style.maxHeight = "calc(100% - 16px)"; menu.style.overflowY = "auto";
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(event.clientX - rect.left, rect.width - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY - rect.top, rect.height - bounds.height - 8))}px`;
  }
  renderer.domElement.addEventListener("contextmenu", event => {
    gesture.context(event);
  });
  const resize = sizeViewport;
  const observer = new ResizeObserver(resize); observer.observe(canvasHost); resize();
  let analysisOverlay = null,traceResistanceOverlays=[],traceRouteMeta=null,traceElevationEnabled=false,traceSnapSamples=[],traceSnapFrame=0,traceSnapEvent=null,traceSnapLastKey='';
  const pulsingNets=new Set();
  const pulseOverlayGroup=new THREE.Group();
  pulseOverlayGroup.name='Pulsing net overlay';
  pulseOverlayGroup.visible=false;
  scene.add(pulseOverlayGroup);
  const pulseOverlayMat=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0.75,depthTest:false,depthWrite:false,toneMapped:false,side:THREE.DoubleSide});
  const pulseMat4=new THREE.Matrix4(),pulseLocalMat4=new THREE.Matrix4();
  let pulsePickIndex=null,pulsePickCount=-1;
  function getPulsePickIndex(){
    if(pulsePickIndex&&pulsePickCount===pickables.length)return pulsePickIndex;
    const map=new Map();
    const add=(nm,entry)=>{if(!nm)return;const k=String(nm);let arr=map.get(k);if(!arr){arr=[];map.set(k,arr);}arr.push(entry);};
    for(const object of pickables){
      if(!object.isMesh||!object.geometry)continue;
      const recs=object.userData?.records;
      if(object.isInstancedMesh&&recs){
        const n=Math.min(recs.length,object.count);
        for(let i=0;i<n;i++){const rec=recs[i];add(rec?.net||rec?.netName,{object,index:i});}
      }else{
        const rec=object.userData?.record;
        add(rec?.net||rec?.netName,{object,index:undefined});
      }
    }
    pulsePickIndex=map;pulsePickCount=pickables.length;
    return map;
  }
  function setPulsingNet(netOrList){
    pulsingNets.clear();
    pulseOverlayGroup.clear();
    pulseOverlayGroup.visible=false;
    if(Array.isArray(netOrList)){for(const n of netOrList)if(n)pulsingNets.add(String(n));}
    else if(netOrList)pulsingNets.add(String(netOrList));
    if(pulsingNets.size&&!mechanical){
      const firstNet=[...pulsingNets][0];
      const hexColor=globalThis.KiCadSheetHierarchyLinks?.netColor?.(firstNet,true)||'#fde047';
      pulseOverlayMat.color.set(hexColor);
      const indexMap=getPulsePickIndex();
      let added=0;
      for(const nm of pulsingNets){
        for(const {object,index} of indexMap.get(nm)||[]){
          if(added>=1500)break;
          object.updateWorldMatrix(true,false);
          if(index!==undefined){
            object.getMatrixAt(index,pulseLocalMat4);
            if(pulseLocalMat4.determinant()===0)continue;
            pulseMat4.multiplyMatrices(object.matrixWorld,pulseLocalMat4);
          }else{
            pulseMat4.copy(object.matrixWorld);
          }
          const m=new THREE.Mesh(object.geometry,pulseOverlayMat);
          m.matrix.copy(pulseMat4);
          m.matrixAutoUpdate=false;
          m.frustumCulled=false;
          m.renderOrder=135;
          pulseOverlayGroup.add(m);
          added++;
        }
        if(added>=1500)break;
      }
      pulseOverlayGroup.visible=added>0;
    }
    invalidate();
  }
  const traceElevationGroup=new THREE.Group();traceElevationGroup.visible=false;scene.add(traceElevationGroup);
  const traceSnapGroup=new THREE.Group();traceSnapGroup.visible=false;scene.add(traceSnapGroup);
  const traceSnapStemBuf=new Float32Array(6);
  const traceSnapStemGeo=new THREE.BufferGeometry();traceSnapStemGeo.setAttribute('position',new THREE.BufferAttribute(traceSnapStemBuf,3));
  const traceSnapStem=new THREE.Line(traceSnapStemGeo,new THREE.LineBasicMaterial({color:0xffffff,depthTest:false,transparent:true,opacity:.95}));traceSnapStem.renderOrder=130;
  const traceSnapDotGeo=new THREE.SphereGeometry(1,14,10);
  const traceSnapBaseDot=new THREE.Mesh(traceSnapDotGeo,new THREE.MeshBasicMaterial({color:0x65e6ff,depthTest:false,toneMapped:false}));traceSnapBaseDot.renderOrder=131;
  const traceSnapTopDot=new THREE.Mesh(traceSnapDotGeo,new THREE.MeshBasicMaterial({color:0xffffff,depthTest:false,toneMapped:false}));traceSnapTopDot.renderOrder=132;
  traceSnapGroup.add(traceSnapStem,traceSnapBaseDot,traceSnapTopDot);
  const snapText=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const traceSnapHud=document.createElement('div');traceSnapHud.className='trace-snap-hud';traceSnapHud.hidden=true;stage.append(traceSnapHud);
  const tracePlotPill=document.createElement('button');tracePlotPill.type='button';tracePlotPill.className='trace-plot-pill';tracePlotPill.hidden=true;tracePlotPill.setAttribute('aria-pressed','false');
  tracePlotPill.title='Overlay a 2D resistance/voltage-drop plot vertically (Z height) along the trace with trace-snapping cursor';
  tracePlotPill.textContent='3D Z-height plot';
  tracePlotPill.addEventListener('click',()=>{
    setTraceElevationPlot(!traceElevationEnabled);
    options.onTraceElevationToggle?.(traceElevationEnabled);
  });
  stage.append(tracePlotPill);
  const tracePalette=[[22,52,168],[26,128,224],[22,198,202],[112,222,118],[246,214,68],[244,128,42],[216,36,48]];
  function traceColorAt(fraction){
    const c=Math.max(0,Math.min(1,fraction)),pos=c*(tracePalette.length-1),idx=Math.min(tracePalette.length-2,Math.floor(pos)),t=pos-idx;
    return [
      (tracePalette[idx][0]+t*(tracePalette[idx+1][0]-tracePalette[idx][0]))/255,
      (tracePalette[idx][1]+t*(tracePalette[idx+1][1]-tracePalette[idx][1]))/255,
      (tracePalette[idx][2]+t*(tracePalette[idx+1][2]-tracePalette[idx][2]))/255
    ];
  }
  function disposeGroupChildren(group){
    for(const child of [...group.children]){
      child.geometry?.dispose?.();
      if(Array.isArray(child.material))child.material.forEach(m=>m?.dispose?.());
      else child.material?.dispose?.();
      group.remove(child);
    }
  }
  function hideTraceSnap(){
    if(traceSnapFrame){cancelAnimationFrame(traceSnapFrame);traceSnapFrame=0;}
    traceSnapEvent=null;traceSnapLastKey='';
    const wasVisible=traceSnapGroup.visible;
    traceSnapGroup.visible=false;traceSnapHud.hidden=true;
    if(lastProbeHint){lastProbeHint='';updateContextHint();}
    if(wasVisible)invalidate();
  }
  function buildTraceElevation(){
    disposeGroupChildren(traceElevationGroup);
    traceSnapSamples=[];
    hideTraceSnap();
    const steps=traceRouteMeta?.resistanceProfile;
    const totalR=traceRouteMeta?.resistanceOhm;
    if(!Array.isArray(steps)||!steps.length||!(totalR>0)){
      traceElevationGroup.visible=false;tracePlotPill.hidden=true;
      return;
    }
    tracePlotPill.hidden=false;
    tracePlotPill.setAttribute('aria-pressed',String(traceElevationEnabled));
    const siMode=traceRouteMeta.siMode||null;
    const fieldMode=traceRouteMeta.fieldMode||(Number.isFinite(traceRouteMeta.dropCurrentA)&&traceRouteMeta.dropCurrentA>0?'drop':'resistance');
    const dropA=Number.isFinite(traceRouteMeta.dropCurrentA)&&traceRouteMeta.dropCurrentA>0?traceRouteMeta.dropCurrentA:1;
    const copperMmByLayer=new Map((traceRouteMeta.sections||[]).map(s=>[s.layer,Number.isFinite(s.copperThicknessMm)&&s.copperThicknessMm>0?s.copperThicknessMm:0.035]));
    const plotHeightMm=Math.max(5.5,Math.min(15,(Number.isFinite(fittedRadius)?fittedRadius:50)*0.13));
    const stepMetric=(step,atStart=false)=>{
      if(siMode&&step.siMeta){
        const sm=step.siMeta;
        if(sm.kind==='aggressor')return 0;
        if(siMode==='next')return Number.isFinite(sm.nextMv)?sm.nextMv:step.cumulativeOhm;
        if(siMode==='fext')return Number.isFinite(sm.fextMv)?sm.fextMv:step.cumulativeOhm;
        if(siMode==='tdr')return Number.isFinite(sm.mismatchOhm)?Math.abs(sm.mismatchOhm):step.cumulativeOhm;
        return Number.isFinite(sm.totalMv)?sm.totalMv:step.cumulativeOhm;
      }
      const startOhm=Number.isFinite(step.cumulativeStartOhm)?step.cumulativeStartOhm:Math.max(0,step.cumulativeOhm-step.stepResistanceOhm);
      const ohm=atStart?startOhm:step.cumulativeOhm;
      if(fieldMode==='drop')return ohm*dropA*1000;
      if(fieldMode==='current-density'){
        const tMm=copperMmByLayer.get(step.layer)||0.035;
        return dropA/Math.max(1e-6,(step.widthMm||0.2)*tMm);
      }
      if(fieldMode==='power-loss'){
        const [sx,sy]=step.start,[ex,ey]=step.end,len=Math.max(1e-4,Math.hypot(ex-sx,ey-sy));
        return dropA*dropA*(step.stepResistanceOhm/len)*1000;
      }
      if(fieldMode==='bottleneck'){
        const [sx,sy]=step.start,[ex,ey]=step.end,len=Math.max(1e-4,Math.hypot(ex-sx,ey-sy));
        const scale=Number.isFinite(traceRouteMeta.dropCurrentA)&&traceRouteMeta.dropCurrentA>0?dropA:1;
        return scale*(step.stepResistanceOhm/len)*1000;
      }
      return ohm;
    };
    let maxMetric=siMode?0:(fieldMode==='drop'?totalR*dropA*1000:fieldMode==='resistance'?totalR:0);
    if(siMode||fieldMode==='current-density'||fieldMode==='power-loss'||fieldMode==='bottleneck'){
      for(const step of steps)if(!step.isZone)maxMetric=Math.max(maxMetric,stepMetric(step,false));
      if(!(maxMetric>0))maxMetric=totalR||1;
    }
    const curtainPos=[],curtainCol=[],topPos=[],topCol=[],tickPos=[];
    const rawSegs=[];
    let cumDist=0;
    for(const step of steps){
      if(step.isZone||!layerInspection.visible(step.layer))continue;
      const [sx,sy]=step.start,[ex,ey]=step.end;
      if(!Number.isFinite(sx)||!Number.isFinite(sy)||!Number.isFinite(ex)||!Number.isFinite(ey))continue;
      const segLen=Math.hypot(ex-sx,ey-sy);
      if(!(segLen>1e-6))continue;
      const baseZ=dcBoardLayerZ(copperPlan.byLayer,explode,step.layer);
      if(!Number.isFinite(baseZ))continue;
      const [wx0,wy0]=world([sx,sy]),[wx1,wy1]=world([ex,ey]);
      const startOhm=Number.isFinite(step.cumulativeStartOhm)?step.cumulativeStartOhm:Math.max(0,step.cumulativeOhm-step.stepResistanceOhm);
      const endOhm=step.cumulativeOhm;
      const isAggressor=Boolean(siMode&&step.siMeta?.kind==='aggressor');
      const m0=stepMetric(step,true),m1=stepMetric(step,false);
      const f0=isAggressor?0:Math.max(0,Math.min(1,m0/maxMetric));
      const f1=isAggressor?0:Math.max(0,Math.min(1,m1/maxMetric));
      const topZ0=baseZ+f0*plotHeightMm,topZ1=baseZ+f1*plotHeightMm;
      const [r0,g0,b0]=traceColorAt(f0),[r1,g1,b1]=traceColorAt(f1);
      // In interference check modes, keep the selected aggressor net crisp & flat on the board
      // and plot the 3D Z-height parameter curtain specifically on the victim nets (or TDR Z0).
      if(traceElevationEnabled&&!isAggressor&&(f0>1e-3||f1>1e-3)){
        // Vertical ribbon curtain (2 triangles per trace step)
        curtainPos.push(wx0,wy0,baseZ, wx1,wy1,baseZ, wx1,wy1,topZ1,  wx0,wy0,baseZ, wx1,wy1,topZ1, wx0,wy0,topZ0);
        curtainCol.push(r0*.65,g0*.65,b0*.65, r1*.65,g1*.65,b1*.65, r1,g1,b1,  r0*.65,g0*.65,b0*.65, r1,g1,b1, r0,g0,b0);
        // Glowing top profile curve
        topPos.push(wx0,wy0,topZ0, wx1,wy1,topZ1);
        topCol.push(r0,g0,b0, r1,g1,b1);
      }
      rawSegs.push({wx0,wy0,wx1,wy1,baseZ,topZ0,topZ1,dist0:cumDist,dist1:cumDist+segLen,ohm0:startOhm,ohm1:endOhm,m0,m1,f0,f1,layer:step.layer,widthMm:step.widthMm||0,siMeta:step.siMeta||null});
      cumDist+=segLen;
    }
    const totalDist=cumDist||traceRouteMeta.lengthMm||1;
    // Downsample snap segments to <= 900 for instant <0.15ms pointer projection
    const stride=Math.max(1,Math.ceil(rawSegs.length/900));
    for(let i=0;i<rawSegs.length;i+=stride){
      const seg=rawSegs[i];
      traceSnapSamples.push({...seg,totalDist,totalR,dropA:Number.isFinite(traceRouteMeta.dropCurrentA)&&traceRouteMeta.dropCurrentA>0?traceRouteMeta.dropCurrentA:null,fieldMode,maxMetric,net:traceRouteMeta.net||''});
    }
    if(rawSegs.length&&(rawSegs.length-1)%stride!==0){
      const seg=rawSegs[rawSegs.length-1];
      traceSnapSamples.push({...seg,totalDist,totalR,dropA:Number.isFinite(traceRouteMeta.dropCurrentA)&&traceRouteMeta.dropCurrentA>0?traceRouteMeta.dropCurrentA:null,fieldMode,maxMetric,net:traceRouteMeta.net||''});
    }
    if(traceElevationEnabled){
      if(curtainPos.length){
        // Subtle vertical reference ticks every ~10% of trace length
        const tickCount=Math.min(10,rawSegs.length);
        for(let t=1;t<=tickCount;t++){
          const seg=rawSegs[Math.min(rawSegs.length-1,Math.floor((t/tickCount)*(rawSegs.length-1)))];
          if(seg)tickPos.push(seg.wx1,seg.wy1,seg.baseZ, seg.wx1,seg.wy1,seg.topZ1);
        }
        const cGeo=new THREE.BufferGeometry();
        cGeo.setAttribute('position',new THREE.Float32BufferAttribute(curtainPos,3));
        cGeo.setAttribute('color',new THREE.Float32BufferAttribute(curtainCol,3));
        const cMesh=new THREE.Mesh(cGeo,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.44,side:THREE.DoubleSide,depthWrite:false,depthTest:false,toneMapped:false}));
        cMesh.renderOrder=126;cMesh.frustumCulled=false;
        const tGeo=new THREE.BufferGeometry();
        tGeo.setAttribute('position',new THREE.Float32BufferAttribute(topPos,3));
        tGeo.setAttribute('color',new THREE.Float32BufferAttribute(topCol,3));
        const tLine=new THREE.LineSegments(tGeo,new THREE.LineBasicMaterial({vertexColors:true,depthTest:false,toneMapped:false}));
        tLine.renderOrder=127;tLine.frustumCulled=false;
        traceElevationGroup.add(cMesh,tLine);
        if(tickPos.length){
          const kGeo=new THREE.BufferGeometry();
          kGeo.setAttribute('position',new THREE.Float32BufferAttribute(tickPos,3));
          const kLines=new THREE.LineSegments(kGeo,new THREE.LineBasicMaterial({color:0xb8eaff,transparent:true,opacity:.28,depthTest:false,toneMapped:false}));
          kLines.renderOrder=126;kLines.frustumCulled=false;
          traceElevationGroup.add(kLines);
        }
      }
      // 2D->3D sculpted topographic mountain surface & iso-contours from the harmonic zone field
      // (Skip coupling bridge quads in siMode so victim parameter curtains remain clean & unobstructed)
      const zoneFields=siMode?[]:(Array.isArray(traceZoneFields)?traceZoneFields:[]);
      const zonePolys=siMode?[]:(Array.isArray(traceRouteMeta.zonePolygons)?traceRouteMeta.zonePolygons:[]);
      if(zoneFields.length||zonePolys.length){
        const terrainRanges=[];
        const zMeshPos=[],zMeshCol=[],zSkirtPos=[],zSkirtCol=[],zIsoPos=[],zIsoFlatPos=[];
        const isoLevels=[0.125,0.25,0.375,0.5,0.625,0.75,0.875];
        const mtnHeight=Math.max(plotHeightMm,Math.min(15.0,Math.max(5.0,(fittedRadius||40)*0.16)));
        if(zoneFields.length){
          // Directional key light for crisp 3D topographic hill-shading (peaks, ridges, side slopes)
          const lx=0.45,ly=-0.52,lz=0.725;
          for(const zf of zoneFields){
            if(!layerInspection.visible(zf.layer))continue;
            const cols=zf.gridCols|0,rows=zf.gridRows|0,mask=zf.gridMask;
            const srcField=(fieldMode==='current-density'||fieldMode==='power-loss'||fieldMode==='bottleneck')?zf.gridScalar:(zf.gridPotential||zf.gridScalar);
            if(!(cols>=2&&rows>=2&&mask&&srcField&&zf.bounds))continue;
            const {minX,minY,maxX,maxY}=zf.bounds;
            const spanX=maxX-minX,spanY=maxY-minY;
            if(!(spanX>1e-4&&spanY>1e-4))continue;
            const baseZ=dcBoardLayerZ(copperPlan.byLayer,explode,zf.layer);
            if(!Number.isFinite(baseZ))continue;
            // Subsample high-res harmonic grid to <= 56x56 for silky <2ms 3D terrain mesh
            const step=Math.max(1,Math.ceil(Math.max(cols,rows)/56));
            const sCols=Math.max(2,Math.floor((cols-1)/step)+1);
            const sRows=Math.max(2,Math.floor((rows-1)/step)+1);
            const rawH=new Float32Array(sCols*sRows);
            const sMask=new Uint8Array(sCols*sRows);
            let hMin=Infinity,hMax=-Infinity;
            for(let r=0;r<sRows;r++){
              const sr=Math.min(rows-1,r*step);
              for(let c=0;c<sCols;c++){
                const sc=Math.min(cols-1,c*step);
                const sIdx=sr*cols+sc,dIdx=r*sCols+c;
                if(!mask[sIdx])continue;
                sMask[dIdx]=1;
                const val=Math.max(0,Math.min(1,srcField[sIdx]||0));
                rawH[dIdx]=val;
                if(val<hMin)hMin=val;
                if(val>hMax)hMax=val;
              }
            }
            const hSpan=hMax-hMin;
            // Normalize terrain elevation to [0.05..1.0] so mountains always have clear sculpted relief
            const normH=new Float32Array(sCols*sRows);
            for(let i=0;i<sMask.length;i++){
              if(!sMask[i])continue;
              const u=hSpan>1e-4?(rawH[i]-hMin)/hSpan:rawH[i];
              normH[i]=0.05+0.95*u;
            }
            // One gentle masked smoothing pass for organic contour slopes
            const smoothH=new Float32Array(normH);
            for(let r=0;r<sRows;r++){
              for(let c=0;c<sCols;c++){
                const idx=r*sCols+c;
                if(!sMask[idx])continue;
                let s=normH[idx]*4,w=4;
                if(c>0&&sMask[idx-1]){s+=normH[idx-1];w++;}
                if(c+1<sCols&&sMask[idx+1]){s+=normH[idx+1];w++;}
                if(r>0&&sMask[idx-sCols]){s+=normH[idx-sCols];w++;}
                if(r+1<sRows&&sMask[idx+sCols]){s+=normH[idx+sCols];w++;}
                smoothH[idx]=s/w;
              }
            }
            const dxW=(spanX/(cols-1))*step,dyW=(spanY/(rows-1))*step;
            const grid=new Array(sRows*sCols).fill(null);
            for(let r=0;r<sRows;r++){
              const py=minY+((Math.min(rows-1,r*step)+0.5)/rows)*spanY;
              for(let c=0;c<sCols;c++){
                const idx=r*sCols+c;
                if(!sMask[idx])continue;
                const px=minX+((Math.min(cols-1,c*step)+0.5)/cols)*spanX;
                const f=smoothH[idx];
                const [wx,wy]=world([px,py]);
                // Surface gradient for 3D hill-shading
                const hL=(c>0&&sMask[idx-1])?smoothH[idx-1]:f;
                const hR=(c+1<sCols&&sMask[idx+1])?smoothH[idx+1]:f;
                const hU=(r>0&&sMask[idx-sCols])?smoothH[idx-sCols]:f;
                const hD=(r+1<sRows&&sMask[idx+sCols])?smoothH[idx+sCols]:f;
                const dzdx=((hR-hL)*mtnHeight)/Math.max(1e-3,2*dxW);
                const dzdy=((hD-hU)*mtnHeight)/Math.max(1e-3,2*dyW);
                const nLen=Math.hypot(-dzdx,dzdy,1)||1;
                const ndotl=Math.max(0,((-dzdx)*lx+(dzdy)*ly+lz)/nLen);
                const shade=0.62+0.46*ndotl+0.12*Math.pow(f,1.6);
                const baseCol=traceColorAt(f);
                const rgb=[Math.min(1,baseCol[0]*shade),Math.min(1,baseCol[1]*shade),Math.min(1,baseCol[2]*shade)];
                grid[idx]={wx,wy,z:baseZ+f*mtnHeight,f,rgb,baseCol};
              }
            }
            const pushSkirt=(p0,p1)=>{
              const c0=p0.baseCol,c1=p1.baseCol;
              zSkirtPos.push(p0.wx,p0.wy,baseZ, p1.wx,p1.wy,baseZ, p1.wx,p1.wy,p1.z,
                             p0.wx,p0.wy,baseZ, p1.wx,p1.wy,p1.z, p0.wx,p0.wy,p0.z);
              zSkirtCol.push(c0[0]*0.42,c0[1]*0.42,c0[2]*0.42, c1[0]*0.42,c1[1]*0.42,c1[2]*0.42, c1[0]*0.82,c1[1]*0.82,c1[2]*0.82,
                             c0[0]*0.42,c0[1]*0.42,c0[2]*0.42, c1[0]*0.82,c1[1]*0.82,c1[2]*0.82, c0[0]*0.82,c0[1]*0.82,c0[2]*0.82);
            };
            for(let r=0;r<sRows-1;r++){
              for(let c=0;c<sCols-1;c++){
                const i00=r*sCols+c,i10=i00+1,i01=i00+sCols,i11=i01+1;
                const a=grid[i00],b=grid[i10],d=grid[i01],e=grid[i11];
                if(a&&b&&e){
                  zMeshPos.push(a.wx,a.wy,a.z, b.wx,b.wy,b.z, e.wx,e.wy,e.z);
                  zMeshCol.push(...a.rgb,...b.rgb,...e.rgb);
                }
                if(a&&e&&d){
                  zMeshPos.push(a.wx,a.wy,a.z, e.wx,e.wy,e.z, d.wx,d.wy,d.z);
                  zMeshCol.push(...a.rgb,...e.rgb,...d.rgb);
                }
                // Boundary vertical skirts for solid sculptural 3D volume
                if(a&&b&&(r===0||!grid[i00-sCols]||!grid[i10-sCols]))pushSkirt(a,b);
                if(d&&e&&(r===sRows-2||!grid[i01+sCols]||!grid[i11+sCols]))pushSkirt(d,e);
                if(a&&d&&(c===0||!grid[i00-1]||!grid[i01-1]))pushSkirt(a,d);
                if(b&&e&&(c===sCols-2||!grid[i10+1]||!grid[i11+1]))pushSkirt(b,e);
                if(a&&b&&d&&e){
                  const edges=[[a,b],[b,e],[e,d],[d,a]];
                  for(const lv of isoLevels){
                    const hits=[];
                    for(const [p0,p1] of edges){
                      if((p0.f<=lv&&p1.f>lv)||(p1.f<=lv&&p0.f>lv)){
                        const t=(lv-p0.f)/(p1.f-p0.f);
                        hits.push([p0.wx+(p1.wx-p0.wx)*t,p0.wy+(p1.wy-p0.wy)*t,baseZ+lv*mtnHeight]);
                      }
                    }
                    if(hits.length>=2){
                      zIsoPos.push(hits[0][0],hits[0][1],hits[0][2], hits[1][0],hits[1][1],hits[1][2]);
                      zIsoFlatPos.push(hits[0][0],hits[0][1],baseZ, hits[1][0],hits[1][1],baseZ);
                    }
                  }
                }
              }
            }
            terrainRanges.push({endFace:zMeshPos.length/9,field:zf});
          }
        }
        if(zSkirtPos.length){
          const skGeo=new THREE.BufferGeometry();
          skGeo.setAttribute('position',new THREE.Float32BufferAttribute(zSkirtPos,3));
          skGeo.setAttribute('color',new THREE.Float32BufferAttribute(zSkirtCol,3));
          skGeo.computeBoundingSphere();
          const skMesh=new THREE.Mesh(skGeo,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.48,side:THREE.DoubleSide,depthWrite:false,depthTest:true,toneMapped:false}));
          skMesh.renderOrder=125;skMesh.frustumCulled=false;
          traceElevationGroup.add(skMesh);
        }
        if(zMeshPos.length){
          const zmGeo=new THREE.BufferGeometry();
          zmGeo.setAttribute('position',new THREE.Float32BufferAttribute(zMeshPos,3));
          zmGeo.setAttribute('color',new THREE.Float32BufferAttribute(zMeshCol,3));
          zmGeo.computeBoundingSphere();
          const zmMesh=new THREE.Mesh(zmGeo,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.80,side:THREE.DoubleSide,depthWrite:false,depthTest:true,toneMapped:false}));
          zmMesh.renderOrder=126;zmMesh.frustumCulled=false;zmMesh.userData.terrainRanges=terrainRanges;
          traceElevationGroup.add(zmMesh);
        }
        if(zIsoPos.length){
          const isoGeo=new THREE.BufferGeometry();
          isoGeo.setAttribute('position',new THREE.Float32BufferAttribute(zIsoPos,3));
          isoGeo.computeBoundingSphere();
          const isoLines=new THREE.LineSegments(isoGeo,new THREE.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.78,depthWrite:false,depthTest:true,toneMapped:false}));
          isoLines.renderOrder=128;isoLines.frustumCulled=false;
          const flatGeo=new THREE.BufferGeometry();
          flatGeo.setAttribute('position',new THREE.Float32BufferAttribute(zIsoFlatPos,3));
          flatGeo.computeBoundingSphere();
          const flatLines=new THREE.LineSegments(flatGeo,new THREE.LineBasicMaterial({color:0x9be8ff,transparent:true,opacity:.32,depthWrite:false,depthTest:false,toneMapped:false}));
          flatLines.renderOrder=127;flatLines.frustumCulled=false;
          traceElevationGroup.add(isoLines,flatLines);
        }
      }
      traceElevationGroup.visible=Boolean(traceElevationGroup.children.length);
    }else{
      traceElevationGroup.visible=false;
    }
  }
  function setTraceElevationPlot(enabled){
    const next=Boolean(enabled);
    if(next===traceElevationEnabled&&traceElevationGroup.visible===next)return traceElevationEnabled;
    traceElevationEnabled=next;
    buildTraceElevation();
    invalidate();
    return traceElevationEnabled;
  }
  const snapProjA=new THREE.Vector3(),snapProjB=new THREE.Vector3();
  function queueTraceSnap(event){
    traceSnapEvent={clientX:event.clientX,clientY:event.clientY};
    if(traceSnapFrame)return;
    traceSnapFrame=requestAnimationFrame(()=>{
      traceSnapFrame=0;
      if(!active||!traceSnapEvent||cameraMoving||wheelPreview||measuring||activeDropDrag||(!traceSnapSamples.length&&!traceZoneFields.length))return;
      const rect=cachedCanvasRect||renderer.domElement.getBoundingClientRect();
      if(!(rect.width>0&&rect.height>0))return;
      const mx=traceSnapEvent.clientX-rect.left,my=traceSnapEvent.clientY-rect.top;
      const halfW=rect.width/2,halfH=rect.height/2;
      const maxDistSq=36*36;
      let bestDistSq=maxDistSq,bestSeg=null,bestT=0;
      const checkSegment=(ax,ay,az,bx,by,bz,seg)=>{
        snapProjA.set(ax,ay,az).project(camera);
        snapProjB.set(bx,by,bz).project(camera);
        if(snapProjA.z>1&&snapProjB.z>1)return;
        const sx0=(snapProjA.x+1)*halfW,sy0=(1-snapProjA.y)*halfH;
        const sx1=(snapProjB.x+1)*halfW,sy1=(1-snapProjB.y)*halfH;
        const dx=sx1-sx0,dy=sy1-sy0,lenSq=dx*dx+dy*dy;
        const t=lenSq>1e-6?Math.max(0,Math.min(1,((mx-sx0)*dx+(my-sy0)*dy)/lenSq)):0;
        const px=sx0+dx*t,py=sy0+dy*t;
        const dSq=(mx-px)*(mx-px)+(my-py)*(my-py);
        if(dSq<bestDistSq){bestDistSq=dSq;bestSeg=seg;bestT=t;}
      };
      for(let i=0;i<traceSnapSamples.length;i++){
        const seg=traceSnapSamples[i];
        checkSegment(seg.wx0,seg.wy0,seg.baseZ,seg.wx1,seg.wy1,seg.baseZ,seg);
        if(traceElevationEnabled)checkSegment(seg.wx0,seg.wy0,seg.topZ0,seg.wx1,seg.wy1,seg.topZ1,seg);
      }
      if(!bestSeg&&traceZoneFields.length){
        // Probe directly over 2D/3D zone fields (including raised 3D mountain peaks when enabled)
        dropDragNdc.set((mx/rect.width)*2-1,-(my/rect.height)*2+1);
        dropDragRaycaster.setFromCamera(dropDragNdc,camera);
        let terrainHitPt=null,terrainField=null;
        if(traceElevationEnabled&&traceElevationGroup.visible){
          const terrainMesh=traceElevationGroup.children.find(ch=>ch.userData?.terrainRanges);
          if(terrainMesh){
            const hits=dropDragRaycaster.intersectObject(terrainMesh,false);
            if(hits.length){
              terrainHitPt=hits[0].point;
              terrainField=terrainMesh.userData.terrainRanges.find(range=>hits[0].faceIndex<range.endFace)?.field;
            }
          }
        }
        const mtnHeight=Math.min(15.0,Math.max(5.0,(fittedRadius||40)*0.16));
        let zoneHit=null,nearest=Infinity;
        for(const zf of traceZoneFields){
          if(terrainField&&terrainField!==zf)continue;
          if(!zf.bounds||!zf.gridMask||!(zf.gridCols>=2&&zf.gridRows>=2))continue;
          if(!layerInspection.visible(zf.layer))continue;
          const baseZ=dcBoardLayerZ(copperPlan.byLayer,explode,zf.layer);
          if(!Number.isFinite(baseZ))continue;
          let wx,wy,hitTopZ=null;
          if(terrainHitPt){
            wx=terrainHitPt.x;wy=terrainHitPt.y;hitTopZ=terrainHitPt.z;
          }else{
            dropDragPlane.set(new THREE.Vector3(0,0,1),-baseZ);
            if(!dropDragRaycaster.ray.intersectPlane(dropDragPlane,dropDragHit))continue;
            wx=dropDragHit.x;wy=dropDragHit.y;
          }
          const bx=wx+centerX,by=centerY-wy;
          const {minX,minY,maxX,maxY}=zf.bounds;
          if(bx<minX||bx>maxX||by<minY||by>maxY)continue;
          const cols=zf.gridCols,rows=zf.gridRows;
          const u=(bx-minX)/Math.max(1e-6,maxX-minX);
          const v=(by-minY)/Math.max(1e-6,maxY-minY);
          const c=Math.max(0,Math.min(cols-1,Math.floor(u*cols)));
          const r=Math.max(0,Math.min(rows-1,Math.floor(v*rows)));
          const idx=r*cols+c;
          if(!zf.gridMask[idx])continue;
          const vPot=zf.gridPotential?Math.max(0,Math.min(1,zf.gridPotential[idx])):0.5;
          const scVal=zf.gridScalar?Math.max(0,Math.min(1,zf.gridScalar[idx])):vPot;
          const zStart=Number.isFinite(zf.zStartOhm)?zf.zStartOhm:0;
          const zEnd=Number.isFinite(zf.zEndOhm)?zf.zEndOhm:(zf.totalRouteOhm||0);
          const ohm=zStart+(zEnd-zStart)*vPot;
          const totalR=zf.totalRouteOhm||traceRouteMeta?.resistanceOhm||1;
          const pct=totalR>0?(ohm/totalR)*100:0;
          const fElev=(zf.fieldMode==='current-density'||zf.fieldMode==='power-loss'||zf.fieldMode==='bottleneck')?scVal:vPot;
          const topZ=traceElevationEnabled?(hitTopZ!==null?hitTopZ:(baseZ+(0.05+0.95*fElev)*mtnHeight)):baseZ;
          // When fields overlap, sample the copper nearest the pointer ray origin.
          const distance=dropDragRaycaster.ray.origin.distanceToSquared(terrainHitPt||dropDragHit);
          if(distance>=nearest)continue;
          nearest=distance;
          zoneHit={zf,wx,wy,baseZ,topZ,ohm,pct,vPot,scVal,fElev};
        }
        if(!zoneHit){hideTraceSnap();return;}
        const {zf,wx,wy,baseZ,topZ,ohm,pct,scVal,fElev}=zoneHit;
        const key=`z:${wx.toFixed(2)},${wy.toFixed(2)},${topZ.toFixed(2)}`;
        if(key!==traceSnapLastKey){
          traceSnapLastKey=key;
          traceSnapStemBuf[0]=wx;traceSnapStemBuf[1]=wy;traceSnapStemBuf[2]=baseZ;
          traceSnapStemBuf[3]=wx;traceSnapStemBuf[4]=wy;traceSnapStemBuf[5]=topZ;
          traceSnapStemGeo.attributes.position.needsUpdate=true;
          traceSnapStem.visible=traceElevationEnabled;
          const camDist=camera.isOrthographicCamera?(camera.top-camera.bottom)/Math.max(1e-6,camera.zoom):camera.position.distanceTo(snapProjA.set(wx,wy,topZ));
          const dotR=Math.max(0.08,Math.min(1.2,camDist*0.0055));
          traceSnapBaseDot.position.set(wx,wy,baseZ);traceSnapBaseDot.scale.setScalar(dotR*0.85);
          traceSnapTopDot.position.set(wx,wy,topZ);traceSnapTopDot.scale.setScalar(dotR*1.15);
          traceSnapTopDot.visible=traceElevationEnabled;
          const [r,g,b]=traceColorAt(scVal);
          traceSnapTopDot.material.color.setRGB(r,g,b);
          traceSnapGroup.visible=true;
          invalidate();
        }
        const resLabel=ohm>=1?`${ohm.toFixed(3)} Ω`:`${(ohm*1000).toFixed(2)} mΩ`;
        const dropA=zf.dropCurrentA||(Number.isFinite(traceRouteMeta?.dropCurrentA)&&traceRouteMeta.dropCurrentA>0?traceRouteMeta.dropCurrentA:null);
        const dropRow=dropA?`<div class="snap-row"><span class="snap-muted">Drop @ ${dropA.toPrecision(3)} A</span><span>${(ohm*dropA*1000).toFixed(2)} mV (${pct.toFixed(1)}%)</span></div>`:'';
        const fieldRow=(zf.fieldMode==='current-density'||zf.fieldMode==='power-loss'||zf.fieldMode==='bottleneck')
          ?`<div class="snap-row"><span class="snap-muted">${zf.fieldMode==='power-loss'?'Local loss':zf.fieldMode==='bottleneck'?'Local bottleneck':'Local density'}</span><span>${(scVal*100).toFixed(0)}% of peak</span></div>`:'';
        traceSnapHud.innerHTML=`<strong>${snapText(zf.net||traceRouteMeta?.net||'Zone')} · ${snapText(zf.layer)} (Zone)</strong>`+
          `<div class="snap-row"><span class="snap-muted">Resistance</span><span>${resLabel} (${pct.toFixed(1)}%)</span></div>`+
          dropRow+fieldRow;
        lastProbeHint=`Probe · ${zf.net||traceRouteMeta?.net||'Zone'} · ${zf.layer} (Zone) · ${resLabel} (${pct.toFixed(1)}%)`+(dropA?` · ${(ohm*dropA*1000).toFixed(2)} mV @ ${dropA.toPrecision(3)} A`:'')+((zf.fieldMode==='current-density'||zf.fieldMode==='power-loss'||zf.fieldMode==='bottleneck')?` · ${(scVal*100).toFixed(0)}% peak`:'');
        updateContextHint();
        traceSnapHud.hidden=false;
        snapProjA.set(wx,wy,topZ).project(camera);
        const sx=(snapProjA.x+1)*halfW,sy=(1-snapProjA.y)*halfH;
        const hudW=traceSnapHud.offsetWidth||180,hudH=traceSnapHud.offsetHeight||64;
        const left=Math.max(8,Math.min(rect.width-hudW-8,sx+14));
        const topPx=Math.max(8,Math.min(rect.height-hudH-8,sy-hudH-10<8?sy+14:sy-hudH-10));
        traceSnapHud.style.left=`${Math.round(left)}px`;
        traceSnapHud.style.top=`${Math.round(topPx)}px`;
        return;
      }
      if(!bestSeg){hideTraceSnap();return;}
      const wx=bestSeg.wx0+(bestSeg.wx1-bestSeg.wx0)*bestT;
      const wy=bestSeg.wy0+(bestSeg.wy1-bestSeg.wy0)*bestT;
      const baseZ=bestSeg.baseZ;
      const topZ=traceElevationEnabled?(bestSeg.topZ0+(bestSeg.topZ1-bestSeg.topZ0)*bestT):baseZ;
      const distMm=bestSeg.dist0+(bestSeg.dist1-bestSeg.dist0)*bestT;
      const ohm=bestSeg.ohm0+(bestSeg.ohm1-bestSeg.ohm0)*bestT;
      const pct=(bestSeg.totalR>0?(ohm/bestSeg.totalR)*100:0);
      const key=`${wx.toFixed(2)},${wy.toFixed(2)},${topZ.toFixed(2)}`;
      if(key!==traceSnapLastKey){
        traceSnapLastKey=key;
        traceSnapStemBuf[0]=wx;traceSnapStemBuf[1]=wy;traceSnapStemBuf[2]=baseZ;
        traceSnapStemBuf[3]=wx;traceSnapStemBuf[4]=wy;traceSnapStemBuf[5]=topZ;
        traceSnapStemGeo.attributes.position.needsUpdate=true;
        traceSnapStem.visible=traceElevationEnabled;
        const camDist=camera.isOrthographicCamera?(camera.top-camera.bottom)/Math.max(1e-6,camera.zoom):camera.position.distanceTo(snapProjA.set(wx,wy,topZ));
        const dotR=Math.max(0.08,Math.min(1.2,camDist*0.0055));
        traceSnapBaseDot.position.set(wx,wy,baseZ);traceSnapBaseDot.scale.setScalar(dotR*0.85);
        traceSnapTopDot.position.set(wx,wy,topZ);traceSnapTopDot.scale.setScalar(dotR*1.15);
        traceSnapTopDot.visible=traceElevationEnabled;
        const [r,g,b]=traceColorAt(bestSeg.f0+(bestSeg.f1-bestSeg.f0)*bestT);
        traceSnapTopDot.material.color.setRGB(r,g,b);
        traceSnapGroup.visible=true;
        invalidate();
      }
      if(bestSeg.siMeta){
        const sm=bestSeg.siMeta;
        if(sm.kind==='tdr'||sm.kind==='aggressor'){
          const symbol=Number.isFinite(sm.zDiffOhm)?'Zdiff':'Z₀';
          traceSnapHud.innerHTML=`<strong>${snapText(sm.net||bestSeg.net)} · ${snapText(bestSeg.layer)}</strong>`+
            `<div class="snap-row"><span class="snap-muted">Local ${symbol}</span><span>${Number(sm.z0Ohm||50).toFixed(2)} Ω</span></div>`+
            (Number.isFinite(sm.mismatchOhm)?`<div class="snap-row"><span class="snap-muted">Δ${symbol} Mismatch</span><span>${sm.mismatchOhm.toFixed(2)} Ω</span></div>`:'');
          lastProbeHint=`Probe · ${sm.net||bestSeg.net} · ${bestSeg.layer} · ${symbol} ${Number(sm.z0Ohm||50).toFixed(2)} Ω`+(Number.isFinite(sm.mismatchOhm)?` · Δ${symbol} ${sm.mismatchOhm.toFixed(2)} Ω`:'');
        }else{
          traceSnapHud.innerHTML=`<strong>Victim: ${snapText(sm.victimNet)} · ${snapText(bestSeg.layer)}</strong>`+
            `<div class="snap-row"><span class="snap-muted">NEXT</span><span>${sm.nextMv.toFixed(2)} mV (${sm.nextDb.toFixed(1)} dB)</span></div>`+
            `<div class="snap-row"><span class="snap-muted">FEXT</span><span>${sm.fextMv.toFixed(2)} mV (${sm.fextDb.toFixed(1)} dB)</span></div>`+
            `<div class="snap-row"><span class="snap-muted">Gap / Overlap</span><span>${sm.gapMm.toFixed(3)} mm · ${sm.overlapMm.toFixed(1)} mm (${sm.pass3W?'3W OK':'3W!'})</span></div>`;
          lastProbeHint=`Probe · Victim ${sm.victimNet} · ${bestSeg.layer} · NEXT ${sm.nextMv.toFixed(2)} mV (${sm.nextDb.toFixed(1)} dB) · FEXT ${sm.fextMv.toFixed(2)} mV · gap ${sm.gapMm.toFixed(3)} mm`;
        }
      }else{
        const resLabel=ohm>=1?`${ohm.toFixed(3)} Ω`:`${(ohm*1000).toFixed(2)} mΩ`;
        const dropRow=bestSeg.dropA?`<div class="snap-row"><span class="snap-muted">Drop @ ${bestSeg.dropA.toPrecision(3)} A</span><span>${(ohm*bestSeg.dropA*1000).toFixed(2)} mV (${pct.toFixed(1)}%)</span></div>`:'';
        traceSnapHud.innerHTML=`<strong>${snapText(bestSeg.net||'Trace')} · ${snapText(bestSeg.layer)}</strong>`+
          `<div class="snap-row"><span class="snap-muted">Distance</span><span>${distMm.toFixed(2)} / ${bestSeg.totalDist.toFixed(2)} mm</span></div>`+
          `<div class="snap-row"><span class="snap-muted">Resistance</span><span>${resLabel} (${pct.toFixed(1)}%)</span></div>`+
          dropRow;
        lastProbeHint=`Probe · ${bestSeg.net||'Trace'} · ${bestSeg.layer} · ${distMm.toFixed(2)} mm · ${resLabel} (${pct.toFixed(1)}%)`+(bestSeg.dropA?` · ${(ohm*bestSeg.dropA*1000).toFixed(2)} mV @ ${bestSeg.dropA.toPrecision(3)} A`:'');
      }
      updateContextHint();
      traceSnapHud.hidden=false;
      snapProjA.set(wx,wy,topZ).project(camera);
      const sx=(snapProjA.x+1)*halfW,sy=(1-snapProjA.y)*halfH;
      const hudW=traceSnapHud.offsetWidth||180,hudH=traceSnapHud.offsetHeight||64;
      const left=Math.max(8,Math.min(rect.width-hudW-8,sx+14));
      const topPx=Math.max(8,Math.min(rect.height-hudH-8,sy-hudH-10<8?sy+14:sy-hudH-10));
      traceSnapHud.style.left=`${Math.round(left)}px`;
      traceSnapHud.style.top=`${Math.round(topPx)}px`;
    });
  }
  let lastSiExplode=0;
  let routeBarrels=null;
  function syncTraceResistance(){
    routeBarrels?.sync();
    if(dropHandleNodes){
      for(const node of [dropHandleNodes.start,dropHandleNodes.end])alignHandle(node);
      if(activeDropDrag)activeDropDrag.planeZ=activeDropDrag.node.holder.position.z;
    }
    for(const entry of traceResistanceOverlays){
      entry.placement.update(entry.overlay.group);
      entry.overlay.group.visible=layerInspection.visible(entry.placement.layer);
    }
    const curExplode=explode?.get?.()||0;
    if(siFieldGroup.visible&&traceRouteMeta&&Math.abs(curExplode-lastSiExplode)>1e-4){
      lastSiExplode=curExplode;
      buildSIField3D(traceRouteMeta);
    }
    if(traceRouteMeta)buildTraceElevation();
  }
  function clearTraceResistance(){
    routeBarrels?.dispose();
    routeBarrels=null;
    for(const entry of traceResistanceOverlays)entry.overlay.dispose();
    traceResistanceOverlays=[];
    traceZoneFields=[];
    traceRouteMeta=null;
    disposeGroupChildren(traceElevationGroup);
    traceElevationGroup.visible=false;
    traceSnapSamples=[];
    tracePlotPill.hidden=true;
    hideTraceSnap();
    clearTraceDropHandles();
    disposeGroupChildren(siFieldGroup);
    siFieldGroup.visible=false;
  }
  const siFieldGroup=new THREE.Group();
  siFieldGroup.renderOrder=145;
  siFieldGroup.visible=false;
  scene.add(siFieldGroup);
  function buildSIField3D(routeMeta){
    disposeGroupChildren(siFieldGroup);
    siFieldGroup.visible=false;
    lastSiExplode=explode?.get?.()||0;
    if(!routeMeta||(!routeMeta.siMagneticRings?.length&&!routeMeta.siNoiseHalos?.length&&!routeMeta.siElectricLines?.length))return;
    // Refined perceptual EM palette: slate-indigo -> cyan-teal -> warm amber -> coral -> crimson
    const palette=[[59,111,216],[34,184,207],[245,184,65],[249,115,22],[239,68,68]];
    const rgbAt=f=>{
      const c=Math.max(0,Math.min(1,f)),p=c*(palette.length-1),i=Math.min(palette.length-2,Math.floor(p)),t=p-i;
      return [(palette[i][0]+t*(palette[i+1][0]-palette[i][0]))/255,(palette[i][1]+t*(palette[i+1][1]-palette[i][1]))/255,(palette[i][2]+t*(palette[i+1][2]-palette[i][2]))/255];
    };
    const layerZ=layer=>{
      const entry=copperPlan.byLayer?.get(layer);
      return entry?entry.z+(explode?.offset?.(layer)||0):top+(explode?.offset?.('F.Cu')||0);
    };
    // Helper: chain connected segments on the same bucket into continuous polylines to eliminate vertex overlap seams
    const chainSegments=(items,keyFn)=>{
      const buckets=new Map();
      for(const it of items){
        const k=keyFn(it);
        if(!buckets.has(k))buckets.set(k,[]);
        buckets.get(k).push(it);
      }
      const chains=[];
      const ptKey=(x,y)=>`${Math.round(x*50)}:${Math.round(y*50)}`;
      for(const [key,list] of buckets){
        const used=new Uint8Array(list.length);
        const byEnd=new Map();
        const addEnd=(pk,idx)=>{if(!byEnd.has(pk))byEnd.set(pk,[]);byEnd.get(pk).push(idx);};
        list.forEach((s,i)=>{addEnd(ptKey(s.ax,s.ay),i);addEnd(ptKey(s.bx,s.by),i);});
        for(let i=0;i<list.length;i++){
          if(used[i])continue;
          used[i]=1;
          const s0=list[i];
          const pts=[[s0.ax,s0.ay],[s0.bx,s0.by]];
          let extended=true;
          while(extended){
            extended=false;
            const tail=pts[pts.length-1];
            for(const ni of (byEnd.get(ptKey(tail[0],tail[1]))||[])){
              if(used[ni])continue;
              const ns=list[ni];
              if(Math.hypot(ns.ax-tail[0],ns.ay-tail[1])<0.04){used[ni]=1;pts.push([ns.bx,ns.by]);extended=true;break;}
              if(Math.hypot(ns.bx-tail[0],ns.by-tail[1])<0.04){used[ni]=1;pts.push([ns.ax,ns.ay]);extended=true;break;}
            }
          }
          extended=true;
          while(extended){
            extended=false;
            const head=pts[0];
            for(const ni of (byEnd.get(ptKey(head[0],head[1]))||[])){
              if(used[ni])continue;
              const ns=list[ni];
              if(Math.hypot(ns.bx-head[0],ns.by-head[1])<0.04){used[ni]=1;pts.unshift([ns.ax,ns.ay]);extended=true;break;}
              if(Math.hypot(ns.ax-head[0],ns.ay-head[1])<0.04){used[ni]=1;pts.unshift([ns.bx,ns.by]);extended=true;break;}
            }
          }
          chains.push({key,sample:s0,pts});
        }
      }
      return chains;
    };
    // 1. Studio-grade continuous Gaussian-falloff ShaderMaterial halos (zero stepped bands, zero internal cap seams)
    if(routeMeta.siNoiseHalos?.length){
      const segs=[];
      for(const h of routeMeta.siNoiseHalos){
        const [ax,ay]=world(h.start),[bx,by]=world(h.end);
        if(!(Math.hypot(bx-ax,by-ay)>1e-4))continue;
        const sev=Math.max(0.18,Math.min(1,h.severity||0.38));
        const bucket=Math.round(sev*8);
        const r=Math.max((h.widthMm||0.25)*1.35,Math.min(1.5,h.haloRadiusMm||0.72));
        segs.push({ax,ay,bx,by,layer:h.layer||'F.Cu',sev,bucket,halfW:(h.widthMm||0.25)*0.5+r});
      }
      const chains=chainSegments(segs,s=>`${s.layer}|${s.bucket}`);
      const pos=[],uv=[],col=[];
      const pushVert=(x,y,z,u,v,c)=>{pos.push(x,y,z);uv.push(u,v);col.push(c[0],c[1],c[2],c[3]);};
      for(const ch of chains){
        const pts=ch.pts;
        if(pts.length<2)continue;
        const z=layerZ(ch.sample.layer)+0.04;
        const hw=ch.sample.halfW;
        const sev=ch.sample.sev;
        const rgb=rgbAt(sev);
        const c=[rgb[0],rgb[1],rgb[2],0.30*sev+0.12];
        // Compute smooth mitered normals at every polyline vertex (clamped to avoid spikes at acute bends)
        const n=pts.length;
        const leftPts=[],rightPts=[];
        for(let i=0;i<n;i++){
          let nx=0,ny=0,scale=1;
          if(i===0){
            const dx=pts[1][0]-pts[0][0],dy=pts[1][1]-pts[0][1],l=Math.hypot(dx,dy)||1;
            nx=-dy/l;ny=dx/l;
          }else if(i===n-1){
            const dx=pts[n-1][0]-pts[n-2][0],dy=pts[n-1][1]-pts[n-2][1],l=Math.hypot(dx,dy)||1;
            nx=-dy/l;ny=dx/l;
          }else{
            const d0x=pts[i][0]-pts[i-1][0],d0y=pts[i][1]-pts[i-1][1],l0=Math.hypot(d0x,d0y)||1;
            const d1x=pts[i+1][0]-pts[i][0],d1y=pts[i+1][1]-pts[i][1],l1=Math.hypot(d1x,d1y)||1;
            const n0x=-d0y/l0,n0y=d0x/l0,n1x=-d1y/l1,n1y=d1x/l1;
            let mx=n0x+n1x,my=n0y+n1y,ml=Math.hypot(mx,my);
            if(ml<1e-4){nx=n0x;ny=n0y;}
            else{mx/=ml;my/=ml;const dot=Math.max(0.45,mx*n0x+my*n0y);scale=Math.min(1.65,1/dot);nx=mx;ny=my;}
          }
          leftPts.push([pts[i][0]+nx*hw*scale,pts[i][1]+ny*hw*scale]);
          rightPts.push([pts[i][0]-nx*hw*scale,pts[i][1]-ny*hw*scale]);
        }
        for(let i=0;i<n-1;i++){
          const l0=leftPts[i],r0=rightPts[i],l1=leftPts[i+1],r1=rightPts[i+1];
          // Two triangles per continuous ribbon span; v=-1 at right edge, 0 at center, +1 at left edge
          pushVert(l0[0],l0[1],z,0,1,c); pushVert(r0[0],r0[1],z,0,-1,c); pushVert(r1[0],r1[1],z,0,-1,c);
          pushVert(l0[0],l0[1],z,0,1,c); pushVert(r1[0],r1[1],z,0,-1,c); pushVert(l1[0],l1[1],z,0,1,c);
        }
        // Soft round semicircular end-caps ONLY at the true open start and end of the polyline
        const capSegs=10;
        for(const [endIdx,prevIdx] of [[0,1],[n-1,n-2]]){
          const cx=pts[endIdx][0],cy=pts[endIdx][1];
          const dx=cx-pts[prevIdx][0],dy=cy-pts[prevIdx][1],l=Math.hypot(dx,dy)||1;
          const baseAng=Math.atan2(dy/l,dx/l);
          for(let s=0;s<capSegs;s++){
            const a0=baseAng-Math.PI*0.5+(Math.PI*s)/capSegs;
            const a1=baseAng-Math.PI*0.5+(Math.PI*(s+1))/capSegs;
            pushVert(cx,cy,z,0,0,c);
            pushVert(cx+Math.cos(a0)*hw,cy+Math.sin(a0)*hw,z,1,0,c);
            pushVert(cx+Math.cos(a1)*hw,cy+Math.sin(a1)*hw,z,1,0,c);
          }
        }
      }
      if(pos.length){
        const geo=new THREE.BufferGeometry();
        geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
        geo.setAttribute('aUv',new THREE.Float32BufferAttribute(uv,2));
        geo.setAttribute('aColor',new THREE.Float32BufferAttribute(col,4));
        geo.computeBoundingSphere();
        const mat=new THREE.ShaderMaterial({
          vertexShader:`
            attribute vec2 aUv;
            attribute vec4 aColor;
            varying vec2 vUv;
            varying vec4 vColor;
            void main(){
              vUv=aUv;
              vColor=aColor;
              gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
            }
          `,
          fragmentShader:`
            varying vec2 vUv;
            varying vec4 vColor;
            void main(){
              float d=clamp(length(vUv),0.0,1.0);
              float gauss=exp(-3.4*d*d)*(1.0-smoothstep(0.72,1.0,d));
              float core=0.14*exp(-14.0*d*d);
              vec3 rgb=mix(vColor.rgb,vec3(1.0),core);
              gl_FragColor=vec4(rgb,vColor.a*gauss);
            }
          `,
          transparent:true,depthWrite:false,depthTest:false,side:THREE.DoubleSide,toneMapped:false
        });
        const mesh=new THREE.Mesh(geo,mat);
        mesh.renderOrder=118;
        mesh.frustumCulled=false;
        siFieldGroup.add(mesh);
      }
    }
    // 2. Crisp high-contrast aggressor spine (subtle dark-ink halo + luminous cyan core) drawn cleanly ON TOP
    if(routeMeta.resistanceProfile?.length){
      const aggSegs=[];
      for(const step of routeMeta.resistanceProfile){
        if(step.siMeta?.kind!=='aggressor')continue;
        const [ax,ay]=world(step.start),[bx,by]=world(step.end);
        if(!(Math.hypot(bx-ax,by-ay)>1e-4))continue;
        aggSegs.push({ax,ay,bx,by,layer:step.layer||'F.Cu',hw:Math.max(0.07,(step.widthMm||0.2)*0.40)});
      }
      const aggChains=chainSegments(aggSegs,s=>`${s.layer}|${Math.round(s.hw*100)}`);
      const inkPos=[],corePos=[];
      for(const ch of aggChains){
        const pts=ch.pts;
        if(pts.length<2)continue;
        const zInk=layerZ(ch.sample.layer)+0.09,zCore=layerZ(ch.sample.layer)+0.11;
        const hwCore=ch.sample.hw,hwInk=hwCore+0.055;
        const emitStrip=(target,hw,z)=>{
          const n=pts.length,lp=[],rp=[];
          for(let i=0;i<n;i++){
            let nx=0,ny=0,sc=1;
            if(i===0){const dx=pts[1][0]-pts[0][0],dy=pts[1][1]-pts[0][1],l=Math.hypot(dx,dy)||1;nx=-dy/l;ny=dx/l;}
            else if(i===n-1){const dx=pts[n-1][0]-pts[n-2][0],dy=pts[n-1][1]-pts[n-2][1],l=Math.hypot(dx,dy)||1;nx=-dy/l;ny=dx/l;}
            else{
              const d0x=pts[i][0]-pts[i-1][0],d0y=pts[i][1]-pts[i-1][1],l0=Math.hypot(d0x,d0y)||1;
              const d1x=pts[i+1][0]-pts[i][0],d1y=pts[i+1][1]-pts[i][1],l1=Math.hypot(d1x,d1y)||1;
              const n0x=-d0y/l0,n0y=d0x/l0,n1x=-d1y/l1,n1y=d1x/l1;
              let mx=n0x+n1x,my=n0y+n1y,ml=Math.hypot(mx,my);
              if(ml<1e-4){nx=n0x;ny=n0y;}else{mx/=ml;my/=ml;sc=Math.min(1.6,1/Math.max(0.45,mx*n0x+my*n0y));nx=mx;ny=my;}
            }
            lp.push([pts[i][0]+nx*hw*sc,pts[i][1]+ny*hw*sc]);
            rp.push([pts[i][0]-nx*hw*sc,pts[i][1]-ny*hw*sc]);
          }
          for(let i=0;i<n-1;i++){
            target.push(lp[i][0],lp[i][1],z, rp[i][0],rp[i][1],z, rp[i+1][0],rp[i+1][1],z,
                        lp[i][0],lp[i][1],z, rp[i+1][0],rp[i+1][1],z, lp[i+1][0],lp[i+1][1],z);
          }
        };
        emitStrip(inkPos,hwInk,zInk);
        emitStrip(corePos,hwCore,zCore);
      }
      if(inkPos.length){
        const iGeo=new THREE.BufferGeometry();
        iGeo.setAttribute('position',new THREE.Float32BufferAttribute(inkPos,3));
        iGeo.computeBoundingSphere();
        const iMesh=new THREE.Mesh(iGeo,new THREE.MeshBasicMaterial({color:0x071826,transparent:true,opacity:0.68,side:THREE.DoubleSide,depthWrite:false,depthTest:false,toneMapped:false}));
        iMesh.renderOrder=130;iMesh.frustumCulled=false;
        siFieldGroup.add(iMesh);
      }
      if(corePos.length){
        const aGeo=new THREE.BufferGeometry();
        aGeo.setAttribute('position',new THREE.Float32BufferAttribute(corePos,3));
        aGeo.computeBoundingSphere();
        const aMesh=new THREE.Mesh(aGeo,new THREE.MeshBasicMaterial({color:0x7ef3ff,transparent:true,opacity:0.96,side:THREE.DoubleSide,depthWrite:false,depthTest:false,toneMapped:false}));
        aMesh.renderOrder=132;aMesh.frustumCulled=false;
        siFieldGroup.add(aMesh);
      }
    }
    // 3. Single batched draw call for silky 36-segment 3D Biot-Savart H-rings & Ampère via rings
    //    with RGBA vertex colors so inner rings glow brightly and outer shells fade gently.
    const linePos=[],lineCol=[];
    const pushLoop=(pts,r,g,b,a)=>{
      const n=pts.length;
      for(let i=0;i<n;i++){
        const p0=pts[i],p1=pts[(i+1)%n];
        linePos.push(p0[0],p0[1],p0[2],p1[0],p1[1],p1[2]);
        lineCol.push(r,g,b,a,r,g,b,a);
      }
    };
    for(const ring of routeMeta.siMagneticRings||[]){
      if(ring.kind==='via-ring'){
        const [wx,wy]=world(ring.at);
        const z0=layerZ(ring.fromLayer||'F.Cu')+0.07,z1=layerZ(ring.toLayer||'B.Cu')+0.07;
        const zLevels=Math.abs(z0-z1)>0.55?[z0,z1]:[(z0+z1)*0.5];
        const sev=Math.max(0.24,Math.min(1,ring.severity||0.55));
        for(const zl of zLevels){
          (ring.radii||[]).forEach((rawRad,idx)=>{
            const rad=Math.max(0.14,Math.min(0.95,rawRad));
            const segs=36,pts=[];
            for(let s=0;s<segs;s++){const ang=2*Math.PI*s/segs;pts.push([wx+Math.cos(ang)*rad,wy+Math.sin(ang)*rad,zl]);}
            const [r,g,b]=rgbAt(Math.max(0.18,sev*(1-idx*0.26)));
            pushLoop(pts,r,g,b,Math.max(0.18,(0.62-idx*0.20)*(0.6+0.4*sev)));
          });
        }
      }else if(ring.kind==='trace-ring'||ring.kind==='zone-ring'){
        const [wx,wy]=world(ring.at);
        const nx=ring.normal[0],ny=-ring.normal[1];
        const zBase=layerZ(ring.layer)+0.05;
        // Clamp loop dimensions strictly to physical trace/edge-fringe scale so wide zones never explode
        const effW=Math.max(0.10,Math.min(0.85,ring.widthMm||0.25));
        const halfW=effW*0.5;
        const hMm=Math.max(0.10,Math.min(0.36,ring.heightMm||0.16));
        const sev=Math.max(0.22,Math.min(1,ring.severity||0.58));
        (ring.shells||[0.5,0.95]).forEach((sh,idx)=>{
          const rx=Math.min(1.15,halfW+hMm*sh*1.15);
          const rzUp=Math.min(0.75,hMm*sh*1.15+0.08);
          const rzDown=Math.min(hMm*0.45,rzUp*0.28);
          const segs=36,pts=[];
          for(let s=0;s<segs;s++){
            const theta=2*Math.PI*s/segs;
            const u=Math.cos(theta)*rx;
            const st=Math.sin(theta);
            const dz=st>=0?st*rzUp:st*rzDown;
            pts.push([wx+nx*u,wy+ny*u,zBase+dz]);
          }
          const [r,g,b]=rgbAt(Math.max(0.18,sev*(1-idx*0.24)));
          pushLoop(pts,r,g,b,Math.max(0.18,(0.66-idx*0.22)*(0.6+0.4*sev)));
        });
      }
    }
    // 4. Transverse arched electric-field (E-field) flux lines bridging aggressor -> victim across gaps
    for(const el of routeMeta.siElectricLines||[]){
      if(!el.start||!el.end)continue;
      const [ax,ay]=world(el.start),[bx,by]=world(el.end);
      const dist=Math.hypot(bx-ax,by-ay);
      if(!(dist>0.03&&dist<=3.5))continue;
      const z0=layerZ(el.layer)+0.06;
      const archH=Math.min(0.45,Math.max(0.08,dist*0.28));
      const sev=Math.max(0.2,Math.min(1,el.severity||0.5));
      const [r,g,b]=rgbAt(Math.min(1,0.45+sev*0.55));
      const segs=12;
      for(let s=0;s<segs;s++){
        const t0=s/segs,t1=(s+1)/segs;
        const p0x=ax+(bx-ax)*t0,p0y=ay+(by-ay)*t0,p0z=z0+Math.sin(Math.PI*t0)*archH;
        const p1x=ax+(bx-ax)*t1,p1y=ay+(by-ay)*t1,p1z=z0+Math.sin(Math.PI*t1)*archH;
        const alpha=0.28+0.40*sev;
        linePos.push(p0x,p0y,p0z,p1x,p1y,p1z);
        lineCol.push(r,g,b,alpha,r,g,b,alpha);
      }
    }
    if(linePos.length){
      const lGeo=new THREE.BufferGeometry();
      lGeo.setAttribute('position',new THREE.Float32BufferAttribute(linePos,3));
      lGeo.setAttribute('color',new THREE.Float32BufferAttribute(lineCol,4));
      lGeo.computeBoundingSphere();
      const lMat=new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:1.0,depthWrite:false,depthTest:false,toneMapped:false});
      const lines=new THREE.LineSegments(lGeo,lMat);
      lines.renderOrder=145;
      lines.frustumCulled=false;
      siFieldGroup.add(lines);
    }
    siFieldGroup.visible=siFieldGroup.children.length>0;
  }
  const traceDropHandleGroup=new THREE.Group();
  traceDropHandleGroup.renderOrder=220;
  scene.add(traceDropHandleGroup);
  let traceDropHandles=[],activeDropDrag=null,hoveredDropHandle=null,dropHandleCallback=null;
  let dropHandleNodes=null;
  const dropDragRaycaster=new THREE.Raycaster(),dropDragNdc=new THREE.Vector2(),dropDragHit=new THREE.Vector3(),dropProjVec=new THREE.Vector3();
  const dropDragPlane=new THREE.Plane(new THREE.Vector3(0,0,1),0);
  function clearTraceDropHandles(){
    disposeGroupChildren(traceDropHandleGroup);
    traceDropHandles=[];
    dropHandleNodes=null;
    hoveredDropHandle=null;
    if(activeDropDrag){
      if(activeDropDrag.rafId)cancelAnimationFrame(activeDropDrag.rafId);
      controls.enabled=true;
      activeDropDrag=null;
      renderer.domElement.style.cursor='';
    }
    dropHandleCallback=null;
  }
  function ensureDropHandleNodes(r,netColor){
    if(dropHandleNodes&&Math.abs(dropHandleNodes.r-r)<1e-3){
      dropHandleNodes.start.halo.material.color.set(netColor);
      dropHandleNodes.end.halo.material.color.set(netColor);
      return dropHandleNodes;
    }
    disposeGroupChildren(traceDropHandleGroup);
    traceDropHandles=[];
    const buildNode=(which,coreColor)=>{
      const holder=new THREE.Group();
      holder.userData.dropHandle=which;
      const core=new THREE.Mesh(
        new THREE.SphereGeometry(r*0.36,20,16),
        new THREE.MeshStandardMaterial({color:coreColor,emissive:coreColor,emissiveIntensity:0.5,roughness:0.22,metalness:0.12,transparent:true,depthWrite:false,depthTest:false})
      );
      core.renderOrder=225;
      core.userData.dropHandle=which;
      const halo=new THREE.Mesh(
        new THREE.TorusGeometry(r*1.12,r*0.095,10,40),
        new THREE.MeshBasicMaterial({color:netColor,depthTest:false,transparent:true,opacity:0.95})
      );
      halo.renderOrder=224;
      halo.userData.dropHandle=which;
      holder.add(halo,core);
      traceDropHandleGroup.add(holder);
      traceDropHandles.push(core,halo);
      return {holder,core,halo,which};
    };
    dropHandleNodes={r,start:buildNode('start','#22c55e'),end:buildNode('end','#f97316')};
    return dropHandleNodes;
  }
  function alignHandle(node){
    const layer=node.holder.userData.layer;
    node.holder.position.z=dcBoardLayerZ(copperPlan.byLayer,explode,layer);
    node.holder.visible=layerInspection.visible(layer);
  }
  function setTraceDropHandles(startPt,endPt,netColor='#38bdf8',onDrag=null){
    dropHandleCallback=typeof onDrag==='function'?onDrag:null;
    if(!active||mechanical||!startPt||!endPt){
      if(dropHandleNodes){clearTraceDropHandles();}
      invalidate();
      return;
    }
    const boardSpan=Math.max(10,(fittedRadius||40)*1.5);
    const r=Math.max(0.32,Math.min(0.75,boardSpan*0.009));
    const nodes=ensureDropHandleNodes(r,netColor);
    const place=(node,pt)=>{
      const [wx,wy]=world([pt.x,pt.y]);
      const layer=copperPlan.byLayer.has(pt.layer)?pt.layer:'F.Cu';
      node.holder.position.set(wx,wy,0);
      node.holder.userData.layer=layer;
      node.core.userData.layer=layer;
      node.halo.userData.layer=layer;
      alignHandle(node);
    };
    place(nodes.start,startPt);
    place(nodes.end,endPt);
    invalidate();
  }
  function pickDropHandleAt(clientX,clientY,rect){
    if(!dropHandleNodes||!traceDropHandles.length)return null;
    // 1. Generous 24px screen-space proximity pick works effortlessly at ANY zoom level.
    const px=clientX-rect.left,py=clientY-rect.top;
    let best=null,bestDist=24;
    for(const key of ['start','end']){
      const node=dropHandleNodes[key];
      if(!node.holder.visible)continue;
      dropProjVec.copy(node.holder.position).project(camera);
      if(dropProjVec.z<-1||dropProjVec.z>1)continue;
      const sx=(dropProjVec.x*0.5+0.5)*rect.width;
      const sy=(-dropProjVec.y*0.5+0.5)*rect.height;
      const d=Math.hypot(px-sx,py-sy);
      if(d<bestDist){bestDist=d;best=node;}
    }
    if(best)return best;
    // 2. Fallback exact 3D raycast when zoomed very close.
    dropDragNdc.set((px/rect.width)*2-1,-(py/rect.height)*2+1);
    dropDragRaycaster.setFromCamera(dropDragNdc,camera);
    const hits=dropDragRaycaster.intersectObjects(traceDropHandles.filter(mesh=>mesh.parent.visible),false);
    if(!hits.length)return null;
    return dropHandleNodes[hits[0].object.userData.dropHandle]||null;
  }
  const onDropHandleDown=event=>{
    try{
      if(!dropHandleNodes||event.button!==0)return;
      const rect=renderer.domElement.getBoundingClientRect();
      if(!(rect.width>0&&rect.height>0))return;
      const node=pickDropHandleAt(event.clientX,event.clientY,rect);
      if(!node)return;
      activeDropDrag={
        which:node.which,
        node,
        planeZ:node.holder.position.z,
        layer:node.holder.userData.layer,
        pointerId:event.pointerId,
        pendingPt:null,
        rafId:0
      };
      node.holder.scale.setScalar(1.28);
      renderer.domElement.style.cursor='grabbing';
      controls.enabled=false;
      event.stopImmediatePropagation();
      event.preventDefault();
      try{renderer.domElement.setPointerCapture(event.pointerId);}catch{}
      invalidate();
    }catch(err){
      controls.enabled=true;activeDropDrag=null;renderer.domElement.style.cursor='';
      globalThis.KiCadStartupHealth?.reportError?.('3D endpoint drag',err);
    }
  };
  const onDropHandleMove=event=>{
    try{
      if(!dropHandleNodes)return;
      if(!activeDropDrag&&(cameraMoving||wheelPreview||event.buttons!==0))return;
      const rect=cachedCanvasRect||renderer.domElement.getBoundingClientRect();
      if(!(rect.width>0&&rect.height>0))return;
      if(!activeDropDrag){
        const hit=pickDropHandleAt(event.clientX,event.clientY,rect);
        const nextHover=hit?hit.which:null;
        if(nextHover!==hoveredDropHandle){
          hoveredDropHandle=nextHover;
          dropHandleNodes.start.holder.scale.setScalar(nextHover==='start'?1.22:1);
          dropHandleNodes.end.holder.scale.setScalar(nextHover==='end'?1.22:1);
          renderer.domElement.style.cursor=nextHover?'grab':'';
          invalidate();
        }
        return;
      }
      if(event.pointerId!==activeDropDrag.pointerId)return;
      dropDragNdc.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
      dropDragRaycaster.setFromCamera(dropDragNdc,camera);
      dropDragPlane.constant=-activeDropDrag.planeZ;
      if(dropDragRaycaster.ray.intersectPlane(dropDragPlane,dropDragHit)){
        // Instant 60/120 FPS handle tracking; rAF-coalesced resistance solve snaps to net copper freely across layers.
        activeDropDrag.node.holder.position.set(dropDragHit.x,dropDragHit.y,activeDropDrag.planeZ);
        invalidate();
        activeDropDrag.pendingPt={x:dropDragHit.x+centerX,y:-dropDragHit.y+centerY};
        if(!activeDropDrag.rafId){
          const dragRef=activeDropDrag;
          dragRef.rafId=requestAnimationFrame(()=>{
            dragRef.rafId=0;
            if(!dragRef.pendingPt)return;
            const pt=dragRef.pendingPt;
            dragRef.pendingPt=null;
            try{dropHandleCallback?.(dragRef.which,pt,false);}catch(err){globalThis.KiCadStartupHealth?.reportError?.('3D endpoint drag',err);}
          });
        }
      }
      event.stopImmediatePropagation();
      event.preventDefault();
    }catch(err){
      controls.enabled=true;activeDropDrag=null;renderer.domElement.style.cursor='';
      globalThis.KiCadStartupHealth?.reportError?.('3D endpoint drag',err);
    }
  };
  const onDropHandleUp=event=>{
    if(!activeDropDrag||event.pointerId!==activeDropDrag.pointerId)return;
    const dragRef=activeDropDrag;
    activeDropDrag=null;
    try{
      if(dragRef.rafId)cancelAnimationFrame(dragRef.rafId);
      try{renderer.domElement.releasePointerCapture(event.pointerId);}catch{}
      dragRef.node.holder.scale.setScalar(1);
      hoveredDropHandle=null;
      renderer.domElement.style.cursor='';
      controls.enabled=true;
      if(dragRef.pendingPt)dropHandleCallback?.(dragRef.which,dragRef.pendingPt,true);
      invalidate();
    }catch(err){
      controls.enabled=true;renderer.domElement.style.cursor='';
      globalThis.KiCadStartupHealth?.reportError?.('3D endpoint drag',err);
    }
  };
  renderer.domElement.addEventListener('pointerdown',onDropHandleDown,true);
  renderer.domElement.addEventListener('pointermove',onDropHandleMove,true);
  renderer.domElement.addEventListener('pointerup',onDropHandleUp,true);
  renderer.domElement.addEventListener('pointercancel',onDropHandleUp,true);
  function buildZoneFieldGroup3D(surface,placement,siMode){
    const group=new THREE.Group();
    const disposables=[];
    // Render order separates the field and arrows without lifting them off the copper.
    const baseZ=copperPlan.byLayer.get(placement.layer).z;
    // 1. Per-pixel GPU DataTexture mapped onto exact Earcut-triangulated zone polygons
    for(const zf of surface.zoneFields||[]){
      if(!Array.isArray(zf.points)||zf.points.length<3||!zf.rgba||!(zf.width>0&&zf.height>0))continue;
      const pts=[];
      for(let i=0;i<zf.points.length;i++){
        const p=zf.points[i],prev=pts[pts.length-1];
        if(!prev||Math.hypot(p[0]-prev[0],p[1]-prev[1])>1e-5)pts.push(p);
      }
      if(pts.length>2&&Math.hypot(pts[0][0]-pts[pts.length-1][0],pts[0][1]-pts[pts.length-1][1])<=1e-5)pts.pop();
      if(pts.length<3)continue;
      const flat=new Float64Array(pts.length*2);
      for(let i=0;i<pts.length;i++){flat[i*2]=pts[i][0];flat[i*2+1]=pts[i][1];}
      const indices=Earcut.triangulate(flat,null,2);
      if(!indices||indices.length<3)continue;
      const {minX,minY,maxX,maxY}=zf.bounds;
      const spanX=Math.max(1e-6,maxX-minX),spanY=Math.max(1e-6,maxY-minY);
      const pos=new Float32Array(pts.length*3);
      const uvs=new Float32Array(pts.length*2);
      for(let i=0;i<pts.length;i++){
        const px=pts[i][0],py=pts[i][1];
        const [wx,wy]=world([px,py]);
        pos[i*3]=wx;pos[i*3+1]=wy;pos[i*3+2]=baseZ;
        uvs[i*2]=(px-minX)/spanX;
        uvs[i*2+1]=(py-minY)/spanY;
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
      geo.setAttribute('uv',new THREE.BufferAttribute(uvs,2));
      geo.setIndex(indices);
      geo.computeBoundingSphere();
      const tex=new THREE.DataTexture(zf.rgba,zf.width,zf.height,THREE.RGBAFormat);
      tex.colorSpace=THREE.SRGBColorSpace;
      tex.magFilter=THREE.LinearFilter;
      tex.minFilter=THREE.LinearFilter;
      tex.wrapS=THREE.ClampToEdgeWrapping;
      tex.wrapT=THREE.ClampToEdgeWrapping;
      tex.generateMipmaps=false;
      tex.flipY=false;
      tex.needsUpdate=true;
      const mat=new THREE.MeshBasicMaterial({
        map:tex,transparent:true,opacity:siMode?0.24:0.92,
        side:THREE.DoubleSide,depthTest:false,depthWrite:false,toneMapped:false
      });
      const mesh=new THREE.Mesh(geo,mat);
      mesh.renderOrder=124;
      group.add(mesh);
      disposables.push(geo,mat,tex);
    }
    // 2. Crisp tiny instanced current-direction arrows (single draw call per layer)
    const arrows=Array.isArray(surface.currentArrows)?surface.currentArrows:[];
    if(arrows.length){
      // Sleek dart/chevron silhouette pointing along +X in local space
      const dartGeo=new THREE.BufferGeometry();
      dartGeo.setAttribute('position',new THREE.Float32BufferAttribute([
        0.58, 0.00, 0,   -0.46,  0.34, 0,   -0.22,  0.00, 0,
        0.58, 0.00, 0,   -0.22,  0.00, 0,   -0.46, -0.34, 0
      ],3));
      const haloMat=new THREE.MeshBasicMaterial({
        color:0x09101c,transparent:true,opacity:0.74,
        side:THREE.DoubleSide,depthTest:false,depthWrite:false,toneMapped:false
      });
      const coreMat=new THREE.MeshBasicMaterial({
        color:0xf8fafc,transparent:true,opacity:0.96,
        side:THREE.DoubleSide,depthTest:false,depthWrite:false,toneMapped:false
      });
      const haloMesh=new THREE.InstancedMesh(dartGeo,haloMat,arrows.length);
      const coreMesh=new THREE.InstancedMesh(dartGeo,coreMat,arrows.length);
      haloMesh.renderOrder=128;coreMesh.renderOrder=129;
      haloMesh.frustumCulled=false;coreMesh.frustumCulled=false;
      const dummy=new THREE.Object3D();
      for(let i=0;i<arrows.length;i++){
        const a=arrows[i];
        const [wx,wy]=world([a.x,a.y]);
        // PCB +Y maps to 3D -Y, so rotate by atan2(-uy, ux)
        const angle=Math.atan2(-a.uy,a.ux);
        const s=Math.max(0.22,a.sizeMm||0.45)*(0.82+0.34*(a.strength||0.5));
        dummy.position.set(wx,wy,baseZ);
        dummy.rotation.set(0,0,angle);
        dummy.scale.set(s*1.28,s*1.28,1);
        dummy.updateMatrix();
        haloMesh.setMatrixAt(i,dummy.matrix);
        dummy.scale.set(s,s,1);
        dummy.updateMatrix();
        coreMesh.setMatrixAt(i,dummy.matrix);
      }
      haloMesh.instanceMatrix.needsUpdate=true;
      coreMesh.instanceMatrix.needsUpdate=true;
      group.add(haloMesh,coreMesh);
      disposables.push(dartGeo,haloMat,coreMat);
    }
    return {
      group,
      dispose(){
        for(const d of disposables)d?.dispose?.();
        group.clear();
        group.removeFromParent();
      }
    };
  }
  let traceZoneFields=[];
  function setTraceResistanceOverlay(surfaces,routeMeta=null){
    const keepElevation=traceElevationEnabled;
    clearTraceResistance();
    if(!active||mechanical){invalidate();return false;}
    if(routeMeta&&typeof routeMeta==='object'){
      traceRouteMeta=routeMeta;
      if(typeof routeMeta.elevationPlot3D==='boolean')traceElevationEnabled=routeMeta.elevationPlot3D;
      else traceElevationEnabled=keepElevation;
    }
    try{
      if(traceRouteMeta?.resistanceVias?.length){
        routeBarrels=createRouteBarrels(THREE,scene,traceRouteMeta.resistanceVias,copperPlan.byLayer,explode,world,layer=>layerInspection.visible(layer));
      }
      for(const surface of surfaces){
        const placement=dcBoardLayerOverlay(surface,copperPlan.byLayer,explode,centerX,centerY);
        if(!placement)continue;
        const hasZoneTex=Array.isArray(surface.zoneFields)&&surface.zoneFields.length>0;
        if(hasZoneTex)traceZoneFields.push(...surface.zoneFields);
        const hasArrows=Array.isArray(surface.currentArrows)&&surface.currentArrows.length>0;
        if(hasZoneTex||hasArrows){
          const zoneOverlay=buildZoneFieldGroup3D(surface,placement,Boolean(traceRouteMeta?.siMode));
          scene.add(zoneOverlay.group);
          traceResistanceOverlays.push({overlay:zoneOverlay,placement});
        }
        const traceSurface=hasZoneTex&&Number.isInteger(surface.zoneTriangleStart)
          ?{...surface,triangles:surface.triangles.slice(0,surface.zoneTriangleStart)}
          :surface;
        if(traceSurface.triangles.length){
          const overlay=createResultOverlay(traceSurface,placement.transform);
          overlay.mesh.material.depthTest=false;overlay.mesh.material.toneMapped=false;
          overlay.mesh.material.opacity=traceRouteMeta?.siMode?.86:.94;
          overlay.mesh.renderOrder=125;overlay.mesh.frustumCulled=false;
          scene.add(overlay.group);traceResistanceOverlays.push({overlay,placement});
        }
      }
    }catch(error){clearTraceResistance();throw error;}
    syncTraceResistance();buildSIField3D(traceRouteMeta);graphicsHealth.invalidate();invalidate();return Boolean(traceResistanceOverlays.length||siFieldGroup.visible);
  }
  const layoutFrame = requestAnimationFrame(() => {
    if (!active) return;
    const w = Math.max(1, canvasHost.clientWidth), h = Math.max(1, canvasHost.clientHeight);
    if (w !== lastFitWidth || h !== lastFitHeight) { resize(); if (!userAdjustedCamera) fit(); }
  });
  const projectAnchor=createAnchorProjector(THREE,{objects:()=>pickables,getCamera:()=>camera,rect:()=>renderer.domElement.getBoundingClientRect(),positionToWorld:(position,side)=>{const [x,y]=world([position.x,position.y]);return new THREE.Vector3(x,y,side==='back'?bottom+explode.offset('B.Cu'):top+explode.offset('F.Cu'));}});
  let activeAnchor=null,anchorSignature='',viewSignature='';
  function notifyAnchor(){if(!activeAnchor)return;const point=projectAnchor(activeAnchor),signature=JSON.stringify(point);if(signature!==anchorSignature){anchorSignature=signature;options.onAnchor?.({anchor:activeAnchor,point});}}
  function notifyView(){const rect=cachedCanvasRect||renderer.domElement.getBoundingClientRect(),signature=JSON.stringify([camera.matrixWorld.elements,camera.projectionMatrix.elements,rect.left,rect.top,rect.width,rect.height]);if(signature!==viewSignature){viewSignature=signature;options.onViewChange?.();}notifyAnchor();}
  function applySilkscreenDetail(){
    if(!silkscreen.length)return [];
    camera.updateMatrixWorld();
    const pixels=renderer.domElement,refresh=[],originals=[];
    const moving=cameraMoving||cameraSettling||Boolean(explodeFrame);
    for(const face of silkscreen){
      const region=face.viewRegion(camera,pixels),map=face.detailMap(region);
      if(!moving&&face.needsRefresh(region))refresh.push([face,region]);
      if(map){
        const material=face.mesh.material;
        originals.push([material,material.map]);
        material.map=map;
      }
    }
    clearTimeout(silkRefreshTimer);
    if(refresh.length)silkRefreshTimer=setTimeout(()=>{
      silkRefreshTimer=null;
      if(!active||contextLost||cameraMoving||cameraSettling||explodeFrame)return;
      let changed=false;
      for(const [face,region] of refresh)changed=face.refresh(region)||changed;
      if(changed){graphicsHealth.invalidate();invalidate();}
    },220);
    return originals;
  }
  function drawFrame(time){
    frame=0;
    const step=wheelZoom.step(time);
    applyingWheelZoom=Boolean(step);
    try{
      if(step){
        if(!cachedCanvasRect)cachedCanvasRect=renderer.domElement.getBoundingClientRect();
        zoomCameraAt(THREE,camera,controls,step.factor,step.cursor,cachedCanvasRect);
        updateClipping();
      }
      controls.update();
    }finally{applyingWheelZoom=false;}
    if(wheelZoom.pending)invalidate();
    else if(cameraSettling&&motionSettleTimer===null&&!cameraMoving)settleCamera(150);
    const resultsBusy=traceResistanceOverlays.length>0||Boolean(analysisOverlay)||siFieldGroup.visible||traceElevationGroup.visible;
    if(pulsingNets.size&&pulseOverlayGroup.visible&&!cameraMoving&&!wheelPreview&&!resultsBusy&&!activeDropDrag){
      const phase=0.18+0.74*(0.5+0.5*Math.sin((time||performance.now())*0.0052));
      pulseOverlayMat.opacity=phase;
      if(!pulseTimer)pulseTimer=setTimeout(()=>{pulseTimer=null;if(active&&pulsingNets.size&&!cameraMoving&&!wheelPreview&&!activeDropDrag)invalidate();},50);
    }
    renderViewport();
  }
  let pulseTimer=null;
  function renderViewport(capture){
    if(!active||contextLost){if(capture)throw Error('The active 3D graphics are unavailable.');return;}
    const moving=!capture&&(cameraMoving||cameraSettling||Boolean(explodeFrame)||Boolean(activeDropDrag));
    const xrayActive=layerInspection.inspecting()||explode.get()>0;
    const xrayNetMoving=moving&&xrayActive&&netInspection.group.visible;
    const resultsActive=traceResistanceOverlays.length>0||Boolean(analysisOverlay)||siFieldGroup.visible||traceElevationGroup.visible;
    const motionPreview=moving&&!wheelPreview&&!xrayActive&&!resultsActive&&selectionDim&&netInspection.group.visible&&denseContext();
    const xrayOrResultsMoving=moving&&(xrayActive||resultsActive||(selectionDim&&netInspection.group.visible));
    // Defer heavy STEP/WRL models during dense motion.
    // NEVER hide board copper or silkscreen during resultsActive scroll/pan (prevents board/results flashing dark).
    const hidePartsForMotion=xrayNetMoving||(moving&&resultsActive&&denseContext())||(xrayOrResultsMoving&&denseContext());
    const hideSilkForWheel=moving&&!resultsActive&&wheelPreview&&denseContext()&&(xrayActive||(selectionDim&&netInspection.group.visible));
    // Full-net geometry lives outside boardGroup. Keep the substrate and edges
    // during zoom, skipping duplicate background copper only in dimmed previews.
    const hideBgCopperForWheel=moving&&(wheelPreview||xrayActive)&&!resultsActive&&selectionDim&&netInspection.group.visible&&denseContext();
    const quickZoom=moving&&wheelPreview&&graphics.constrained&&(denseContext()||netInspection.group.visible);
    // Avoid dynamic setPixelRatio() swapchain reallocations on desktop GPUs during zoom;
    // only downscale on constrained GPUs.
    const renderRatio=quickZoom?Math.min(fullPixelRatio,.72):fullPixelRatio;
    if(renderer.getPixelRatio()!==renderRatio)renderer.setPixelRatio(renderRatio);
    if(measuring)updateMeasurementGraphics();
    if(layerInspection.board()||motionPreview||moving||flex?.enabled)terminalLabels.visible=false;
    else terminalLabelController.update();
    const silkMaps=motionPreview||moving?[]:applySilkscreenDetail();
    const deferShadow=moving&&renderer.shadowMap.needsUpdate;
    if(deferShadow)renderer.shadowMap.needsUpdate=false;
    const prevPartsVisible=parts.visible;
    if(hidePartsForMotion&&prevPartsVisible)parts.visible=false;
    const prevPulseVisible=pulseOverlayGroup.visible;
    const hidePulse=(moving||resultsActive)&&prevPulseVisible;
    if(hidePulse)pulseOverlayGroup.visible=false;
    const hiddenSilk=[],hiddenCopper=[];
    if(hideSilkForWheel){for(const face of silkscreen)if(face.mesh.visible){face.mesh.visible=false;hiddenSilk.push(face.mesh);}}
    if(hideBgCopperForWheel){
      for(const group of copperGroups.values())if(group.visible){group.visible=false;hiddenCopper.push(group);}
      for(const {mesh} of viaExplode)if(mesh.visible){mesh.visible=false;hiddenCopper.push(mesh);}
    }
    let rendered=false;shaderFailure=false;try{
      if(flex?.enabled)flex.render(renderer,scene,camera);
      else if(pipeline&&!moving&&!resultsActive){pipeline.composer.render();const graphicsError=(modelInventoryPending||pendingModelCounts.size||pendingZoneQueue.length)?gl.NO_ERROR:graphicsHealth.check();if(shaderFailure||graphicsError!==gl.NO_ERROR)throw Error(`Enhanced rendering failed (shader=${shaderFailure}, WebGL=${graphicsError}).`);}
      else {
        if(motionPreview)netInspection.withMotionDetail(()=>renderNetMotion(renderer,scene,camera,boardGroup,edges.visible?motionOutline:null));
        else renderer.render(scene,camera);
        if(shaderFailure)throw Error('Board rendering shader failed.');
      }
      renderCount++;rendered=true;
    }catch(error){
      console.warn('3D rendering fallback:',error?.message||String(error));
      if(pipeline){fallbackQuality('Enhanced rendering could not complete. Balanced rendering is active.');invalidate();}
      else graphicsNotice('The graphics device could not draw this view. Try Low quality or reopen 3D.');
    }finally{
      if(hidePartsForMotion)parts.visible=prevPartsVisible;
      if(hidePulse)pulseOverlayGroup.visible=prevPulseVisible;
      for(const mesh of hiddenSilk)mesh.visible=true;
      for(const group of hiddenCopper)group.visible=true;
      if(deferShadow)renderer.shadowMap.needsUpdate=true;
      for(const [material,map] of silkMaps)material.map=map;
    }
    if(rendered){
      drawMeasurementLens();
      if(capture)return capture(renderer.domElement,[snapTarget,measurementLabel,measurementLens]);
      if(!moving||activeAnchor||options.onViewChange)notifyView();
    }
    if(capture)throw Error('The active 3D graphics could not be captured.');
  }
  const onContextLost=event=>{event.preventDefault();wheelZoom.clear();contextLost=true;cancelAnimationFrame(frame);frame=0;qualitySelect.disabled=true;graphicsNotice('The graphics context was interrupted. The board and selection are retained while the browser recovers.',true);};
  const onContextRestored=()=>{if(!active)return;contextLost=false;cameraMoving=false;qualitySelect.disabled=false;disposePipeline();registerCopperDepthPrecision(renderer,scene);environment?.dispose();environment=createEnvironment();scene.environment=environment?.texture||null;renderer.shadowMap.needsUpdate=true;quality='balanced';qualitySelect.value=quality;host.dataset.quality=quality;applyLighting(lighting,false);graphicsNotice('Graphics restored. Balanced rendering is active; High quality can be selected again.');sizeViewport();invalidate();};
  renderer.domElement.addEventListener('webglcontextlost',onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored',onContextRestored);
  const closeVisibility=event=>{const path=event?.composedPath?.()||[];if(!path.includes(displayButton)&&!path.includes(visibilityOptions))setDisplayOpen(false);if(!path.includes(menu))menu.hidden=true;if(compactToolbar?.open&&!path.includes(moreButton)&&!path.includes(secondaryTools))compactToolbar.close();};
  const escapeVisibility=event=>{if(event.key==='Escape'){if(!visibilityOptions.hidden){setDisplayOpen(false,true);event.preventDefault();event.stopImmediatePropagation();return;}if(!menu.hidden){menu.hidden=true;event.preventDefault();event.stopImmediatePropagation();return;}if(compactToolbar?.open){compactToolbar.close();event.preventDefault();event.stopImmediatePropagation();}}};
  document.addEventListener('pointerdown',closeVisibility,true);globalThis.addEventListener?.('kicad:outside-dismiss',closeVisibility);shadow.addEventListener('keydown',escapeVisibility,true);
  applyQuality(initialQuality,false);
  if(!mechanical&&typeof setTimeout==='function'){cameraSettling=true;clearTimeout(motionSettleTimer);motionSettleTimer=setTimeout(()=>{motionSettleTimer=null;cameraSettling=false;invalidate();},140);}
  function refreshFallbackViews(){
    if(Object.keys(externalSelection).length)setSelection(externalSelection);
    probeRegistry.forEach(probe=>probe.sourceChanged());
  }
  if(modelInventoryPending)updateComponentVisibility();
  const modelReady=loadRepositoryModels(options.boardPath ? globalThis.KiCadRepoModels.modelSource(sourceAST) : null);
  void modelReady.catch(()=>{});
  async function captureMechanicalView(view='top') {
    if(!mechanical)throw new Error('Mechanical capture requires mount option mechanical:true.');
    if(!boardViewPresets.some(preset=>preset.id===view))throw new Error('Unsupported mechanical view preset.');
    if(!active||captureAbort.signal.aborted)throw new Error('Mechanical viewer is closed.');
    let timer,abort;
    try{await Promise.race([modelReady,new Promise((resolve,reject)=>{abort=()=>reject(new Error('Mechanical capture cancelled: viewer closed.'));captureAbort.signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>reject(new Error('Mechanical model loading timed out; no incomplete capture exported.')),45000);})]);}
    finally{clearTimeout(timer);if(abort)captureAbort.signal.removeEventListener('abort',abort);}
    if(!active||contextLost||captureAbort.signal.aborted)throw new Error('Mechanical graphics are unavailable or closed.');
    userAdjustedCamera=true;setSelection({});showTerminalLabels=false;terminalLabels.visible=false;measureGroup.visible=false;selectionGeometry.clear();analysisOverlay?.dispose();analysisOverlay=null;
    for(const {mesh}of visibilityRecords)mesh.visible=false;for(const group of copperGroups.values())group.visible=false;
    boardGroup.updateWorldMatrix(true,true);
    const bounds=new THREE.Box3(),temporary=new THREE.Box3();
    boardGroup.traverse(object=>{if(!object.geometry)return;for(let node=object;node;node=node.parent)if(!node.visible)return;
      if(object.isInstancedMesh){object.computeBoundingBox();if(object.boundingBox)bounds.union(temporary.copy(object.boundingBox).applyMatrix4(object.matrixWorld));}
      else{object.geometry.computeBoundingBox();if(object.geometry.boundingBox)bounds.union(temporary.copy(object.geometry.boundingBox).applyMatrix4(object.matrixWorld));}
    });
    if(bounds.isEmpty()||[...bounds.min.toArray(),...bounds.max.toArray()].some(value=>!Number.isFinite(value)||Math.abs(value)>1e6))throw new Error('No finite, bounded mechanical board or assembly geometry.');
    const preset=boardViewPreset(view),direction=new THREE.Vector3(...preset.direction).normalize(),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3()),distance=Math.max(1,size.length()*2);
    if(view==='top')direction.set(0,0,1);if(view==='bottom')direction.set(0,0,-1);
    const captureCamera=new THREE.OrthographicCamera(-1,1,1,-1,.01,distance*4);
    captureCamera.up.fromArray(view==='top'||view==='bottom'?[0,1,0]:preset.up);captureCamera.position.copy(center).addScaledVector(direction,distance);captureCamera.lookAt(center);captureCamera.updateMatrixWorld(true);
    const captureFrame=mechanicalCaptureFrame(bounds,captureCamera,canvasHost.clientWidth,canvasHost.clientHeight,{x:centerX,y:centerY}),{width:pixelWidth,height:pixelHeight,worldWidth,worldHeight}=captureFrame;
    captureCamera.left=-worldWidth/2;captureCamera.right=worldWidth/2;captureCamera.top=worldHeight/2;captureCamera.bottom=-worldHeight/2;captureCamera.updateProjectionMatrix();
    let image;
    try{renderer.setPixelRatio(1);renderer.setSize(pixelWidth,pixelHeight,false);renderer.shadowMap.needsUpdate=true;renderer.render(scene,captureCamera);image=renderer.domElement.toDataURL('image/png');}
    finally{if(active)sizeViewport();}
    if(!image?.startsWith('data:image/png'))throw new Error('Mechanical PNG capture failed.');
    const warnings=[...modelDiagnostics];if(loadedModelIndexes.size<board.components.length)warnings.push('Some component models are unavailable; saved-footprint stand-ins may be shown.');
    if(!board.stackup?.some(layer=>Number.isFinite(layer.thickness)))warnings.push('Saved stackup thickness is unavailable; the 3D substrate uses a 1.6 mm display fallback.');
    return {image,warnings,projection:'orthographic',view,width:pixelWidth,height:pixelHeight,mmPerPixel:worldHeight/pixelHeight,planar:view==='top',bounds:captureFrame.bounds,viewBounds:{left:-worldWidth/2,right:worldWidth/2,top:worldHeight/2,bottom:-worldHeight/2},mechanical:true};
  }
  return { host, board,ready:modelReady,captureMechanicalView,captureViewport:renderViewport,getDCViewport:()=>dcViewport,
    getProbeCount(){return probeRegistry.size();},
    createProbeViewport(probeHost,probeOptions={}){
      if(!active)throw Error('The parent 3D scene is closed.');
      flushPendingZones();
      return probeRegistry.create(()=>createSharedProbeViewport({THREE,OrbitControls,host:probeHost,source:boardGroup,sourceScene:scene,sourceRenderer:renderer,board,
        materialFor:object=>probeCopperMaterials.forMaterial(probeMaterials.get(object)||object.material),instanceColorFor:object=>probeInstanceColors.has(object)?probeInstanceColors.get(object):object.instanceColor,
        netInspectionSource,motionOutline,denseContext,
        orthographic:Boolean(camera.isOrthographicCamera),explodeAmount:explode.get(),netHighlightColor,dark:host.dataset.theme!=='light',terminalSource,showNetNames:terminalAnnotations.getState().nets,showTerminalNumbers:terminalAnnotations.getState().numbers,...probeOptions}));
    },
    setLayerView,
    layerViewCapabilities(){return {visibility:[...sidebarLayers],focus:[...copperPlan.byLayer.keys()]};},
    objectVisibilityCapabilities(){return {supportedTypes:[...objectVisibility.supportedTypes],unsupportedTypes:['graphics','texts','regions','dimensions','rooms','footprints']};},
    setObjectVisibility(input={}) {
      const next=objectVisibilityPolicy(input||{});
      const mountingChanged=next.mounting!==objectVisibility.mounting;
      if(mountingChanged||next.side!==objectVisibility.side||JSON.stringify(next.hiddenTypes)!==JSON.stringify(objectVisibility.hiddenTypes))userAdjustedCamera=true;
      objectVisibility=next;
      for(const [kind,control] of mountingToggles)control.checked=next.mounting==='all'||next.mounting===kind;
      if(mountingChanged){
        clearTimeout(silkRefreshTimer);silkRefreshTimer=null;
        for(const face of silkscreen)face.setArtworkFilter(!layerInspection.board()&&next.mounting==='all'?null:silkMountingVisible);
      }
      for(const {mesh,type,layer,mounting}of visibilityRecords)mesh.visible=!mechanical&&objectVisibility.visible(type,layer,mounting);
      syncViaLayerVisibility();
      updateComponentVisibility();
      setSelection(externalSelection);
      return {hiddenTypes:[...objectVisibility.hiddenTypes],side:objectVisibility.side,mounting:objectVisibility.mounting,supportedTypes:[...objectVisibility.supportedTypes],unsupportedTypes:[...objectVisibility.unsupportedTypes]};
    },
    setMeasurementMode,clearMeasurements,setPinOneMarkers,setTerminalLabels,setTerminalNumbers,getTerminalLabelState:()=>terminalAnnotations.getState(),
    measurementState(){return{mode:measuring,unit:measurementUnit,...measurementSession.snapshot()};},
    setQuality(value){return applyQuality(value);},
    getRenderStats(){flushPendingZones();const plan=qualityViewport(canvasHost.clientWidth,canvasHost.clientHeight,globalThis.devicePixelRatio,graphics.maxDimension,quality,graphics);return{...plan,...modelResources.stats(),graphicsHealth:graphicsHealth.stats(),modelGraph:{...modelGraph.stats(),decodeConcurrency},padGeometryCache:sharedPadGeometry.stats(),zones:{...zoneSourceStats,...zoneStats},selectionMaterials:selectionAppearance.stats(),silkscreen:silkscreen.map(face=>face.sampling()),graphicsTier:graphics.tier,defaultQuality:graphics.defaultQuality,maxDimension:graphics.maxDimension,antialias:gl.getContextAttributes()?.antialias===true,effectiveAntialias:pipeline?.fxaa?'fxaa':pipeline?'smaa':gl.getContextAttributes()?.antialias?'native-msaa':'none',postprocessSamples:pipeline?.composer.renderTarget1.samples||0,floatTargets:graphics.premium||renderer.extensions.has('EXT_color_buffer_float'),environmentLighting:Boolean(scene.environment),ambientOcclusion:Boolean(pipeline?.passes.some(pass=>pass instanceof GTAOPass&&pass.enabled)),lighting:lightingRig.state(),renderCount,contextLost,gpuTextures:renderer.info.memory.textures,drawCalls:renderer.info.render.calls,loadedModelCount:loadedModelIndexes.size,componentCount:board.components.length};},
    setTraceResistanceOverlay,
    setTraceElevationPlot,
    setTraceDropHandles,
    setPulsingNet,
    setAnalysisOverlay(surface) {
      graphicsHealth.invalidate();
      if (!active) return { placed: false, reason: "3D viewer is closed." };
      if(mechanical)return {placed:false,reason:'Mechanical views exclude electrical result overlays.'};
      if (!surface) { analysisOverlay?.dispose(); analysisOverlay = null; invalidate();return { placed: false, reason: "Overlay cleared." }; }
      const basis = surface.zBasis;
      const savedLayer = surface.layer;
      const boardLayerPlacement = surface.boardLayer === true ? dcBoardLayerOverlay(surface,copperPlan.byLayer,explode,centerX,centerY) : null;
      if (surface.boardLayer === true && !boardLayerPlacement) return { placed: false, reason: "Fast DC result requires a known saved copper layer and zero-height layer coordinates." };
      if (!boardLayerPlacement && ((surface.zKnown && !["front-depth", "board-center"].includes(basis)) || (!surface.zKnown && !["F.Cu", "B.Cu"].includes(savedLayer)))) return { placed: false, reason: "Saved result elevation basis or board layer is unknown; use the standalone result scene." };
      const transform = boardLayerPlacement?.transform || (([x, y, z]) => [x - centerX, centerY - y, surface.zKnown ? (basis === "front-depth" ? thickness / 2 - z : z) : (savedLayer === "F.Cu" ? thickness / 2 : -thickness / 2)]);
      const next = createResultOverlay(surface, transform);
      if(boardLayerPlacement){next.boardLayerPlacement=boardLayerPlacement;boardLayerPlacement.update(next.group);}
      // Internal copper/thermal layers must remain inspectable on the opaque PCB.
      // The result UI identifies this as showing the selected field through the board.
      next.mesh.material.depthTest = false; next.mesh.renderOrder = 20;
      analysisOverlay?.dispose(); analysisOverlay = next; scene.add(next.group);
      invalidate();
      return { placed: true, basis: boardLayerPlacement ? savedLayer : surface.zKnown ? basis : savedLayer, flat: Boolean(boardLayerPlacement)||!surface.zKnown };
    },
    setAnalysisProbes(probes) { analysisOverlay?.setProbes(probes);invalidate(); },
    setAnalysisOpacity(value) { analysisOverlay?.setOpacity(value);invalidate(); },
    setSelection(selection){return setSelection(selection,false);},
    setExplode,getExplode:()=>explode.get(),
    setOrthographic,isOrthographic:()=>Boolean(camera.isOrthographicCamera),
    projectAnchor,
    setAnchor(anchor){activeAnchor=anchor&&typeof anchor==='object'?anchor:null;anchorSignature='';if(activeAnchor)notifyAnchor();else options.onAnchor?.({anchor:null,point:null});},
    setSelectionPresentation(selection,{color,dim,partFocus=false}={}){
      if(color!==undefined)updateNetHighlightColor(color);
      if(dim!==undefined)selectionDim=Boolean(dim);
      return setSelection(selection,Boolean(partFocus));
    },
    setNetHighlightColor(value){if(updateNetHighlightColor(value))setSelection(externalSelection);},
    setSelectionDim(enabled){const next=Boolean(enabled);if(next!==selectionDim){selectionDim=next;setSelection(externalSelection);}return selectionDim;},
    selectionAppearanceCapabilities(){return {dim:true,instanceColors:true,desaturatesTextures:false,fullNet3d:true,internalCopper:true,viaSpans:true,translucentContext:true};},
    setLighting(value,{persist=true}={}){return applyLighting(value,persist);},
    getLightingState(){return lightingRig.state();},
    getNetInspectionState(){return netInspection.state();},
    setFullNet3D(enabled){fullNet3D=Boolean(enabled);setSelection(externalSelection);return fullNet3D;},
    setSelectionMode(mode){selectionMode=['all','part','net','pin'].includes(mode)?mode:'all';},
    focusPosition(position,{bounds,side='front',layer,reference}={}){
      if(!active||![position?.x,position?.y].every(value=>Number.isFinite(value)&&Math.abs(value)<=1e6))return false;
      const component=board.components[componentIndexes.get(reference)],componentSide=component?.layer?.startsWith('B.')?'back':'front';
      sizeViewport();const [x,y]=world([position.x,position.y]),surface=side==='back'?bottom:top,z=component?(componentSide==='back'?bottom:top)+explode.componentOffset(componentSide):copperPlan.byLayer.has(layer)?copperPlan.byLayer.get(layer).z+explode.offset(layer):surface+explode.offset(side==='back'?'B.Cu':'F.Cu'),target=new THREE.Vector3(x,y,z),direction=camera.position.clone().sub(controls.target);
      if(direction.lengthSq()<1e-10)direction.set(.45,-.38,1);direction.normalize();direction.z=(side==='back'?-1:1)*Math.abs(direction.z||.3);direction.normalize();
      const w=Number.isFinite(bounds?.w)?Math.max(8,Math.min(1e6,bounds.w*1.3)):8,h=Number.isFinite(bounds?.h)?Math.max(8,Math.min(1e6,bounds.h*1.3)):8;
      const distance=boxFitDistance([w,h,thickness+4],direction.toArray(),45,camera.aspect,.8,camera.up.toArray());if(!distance)return false;
      wheelZoom.clear();
      if(camera.isOrthographicCamera)fitProjection(camera,distance);
      userAdjustedCamera=true;controls.maxDistance=Math.max(controls.maxDistance,distance*2);camera.position.copy(target).addScaledVector(direction,Math.max(controls.minDistance,distance));controls.target.copy(target);controls.update();updateClipping();invalidate();return true;
    },
    fit(topView=false){if(active){userAdjustedCamera=true;fit(topView);}},
    netAtPointer,
    rotate(degrees=15){if(!active||!Number.isFinite(degrees))return false;userAdjustedCamera=true;const offset=camera.position.clone().sub(controls.target).applyAxisAngle(camera.up,degrees*Math.PI/180);camera.position.copy(controls.target).add(offset);controls.update();updateClipping();invalidate();return true;},
    flip(){if(!active)return false;userAdjustedCamera=true;const offset=camera.position.clone().sub(controls.target);camera.position.copy(controls.target).sub(offset);controls.update();updateClipping();invalidate();return true;},
    setView(view){if(!active||!boardViewPresets.some(preset=>preset.id===view))return false;userAdjustedCamera=true;fit(view);return true;},
    zoom(factor){if(!active||!Number.isFinite(factor)||factor<=0)return;const offset=camera.position.clone().sub(controls.target);const distance=Math.max(controls.minDistance,Math.min(controls.maxDistance,offset.length()/factor));if(offset.length()>0)camera.position.copy(controls.target).add(offset.setLength(distance));controls.update();},
    setTheme(dark) {
      if (!active) return;
      host.dataset.theme = dark ? "dark" : "light";
      scene.background.setHex(dark ? 0x151820 : mechanical ? 0xffffff : 0xe7ebf1);
      selectionGeometry.setTheme(dark);footprintFocus.setTheme(dark);
      resize();
      invalidate();
    },
    selectReference(reference) {
      const index = componentIndexes.get(reference);
      if (index == null || !componentMesh || !componentMatrices[index] || !active || !population[index]) return false;
      const model = modelGroups.get(index);
      if (model?.children.length) {
        const record = board.components[index];
        const [x, y] = world(record.at);
        select(record, new THREE.Vector3(x, y, (record.layer?.startsWith("B.") ? bottom : top)+explode.componentOffset(record.layer?.startsWith("B.")?'back':'front')), model);
        return true;
      }
      const current = new THREE.Matrix4(); componentMesh.getMatrixAt(index, current);
      if (current.determinant() === 0) return false;
      const record = board.components[index];
      const [x, y] = world(record.at);
      const point = new THREE.Vector3(x, y, (record.layer?.startsWith("B.") ? bottom - 1.1 : top + 1.1)+explode.componentOffset(record.layer?.startsWith("B.")?'back':'front'));
      componentMesh.localToWorld(point);
      select(record, point, componentMesh, index);
      return true;
    },
    setPopulation(entries) {
      if (!componentMesh || !active) return;
      population = populationMask(board.components, entries);
      updateComponentVisibility();
      setSelection(externalSelection);
      if (selected?.record?.ref) {
        const index = componentIndexes.get(selected.record.ref);
        if (index != null && !population[index]) clearSelection();
      }
    },
    dispose() { flex?.dispose();clearAnalysisHover(); clearTimeout(pulseTimer); pulseTimer=null; probeRegistry.dispose();probeCopperMaterials.dispose();clearTimeout(silkRefreshTimer);clearTimeout(silkInitTimer);clearTimeout(zoneSliceTimer);clearTimeout(motionSettleTimer);clearTimeout(modelBatchTimer);clearTimeout(measurementPreviewTimer);snapTint.geometry=snapPlaceholder;for(const face of silkscreen)face.dispose();terminalAnnotations.dispose();if(measuring)options.onMeasurementMode?.(false);active = false;captureAbort.abort(); analysisOverlay?.dispose();clearTraceResistance(); stepClient?.dispose(); cancelAnimationFrame(frame); cancelAnimationFrame(layoutFrame);cancelAnimationFrame(explodeFrame); observer.disconnect();compactToolbar.dispose();document.removeEventListener('pointerdown',closeCompactTools);shadow.removeEventListener('keydown',escapeCompactTools,true);controls.removeEventListener('change',onControlsChange); controls.removeEventListener("change", updateClipping); controls.removeEventListener("start", cameraInteraction); controls.removeEventListener("end", cameraInteractionEnd); controls.dispose();renderer.domElement.removeEventListener('wheel',onZoomWheel,true);disposePipeline();lightingRig.dispose();environment?.dispose();renderer.domElement.removeEventListener('webglcontextlost',onContextLost);renderer.domElement.removeEventListener('webglcontextrestored',onContextRestored);document.removeEventListener('pointerdown',closeVisibility,true);globalThis.removeEventListener?.('kicad:outside-dismiss',closeVisibility);shadow.removeEventListener('keydown',escapeVisibility,true);shadow.removeEventListener('keydown',escapeMeasurement);
    renderer.domElement.removeEventListener('pointerdown',measurementTouchCapture,true);
    renderer.domElement.removeEventListener('pointerdown',onDropHandleDown,true);
    renderer.domElement.removeEventListener('pointermove',onDropHandleMove,true);
    renderer.domElement.removeEventListener('pointerup',onDropHandleUp,true);
    renderer.domElement.removeEventListener('pointercancel',onDropHandleUp,true);netInspection.dispose();selectionGeometry.dispose();selectionAppearance.dispose();footprintFocus.dispose();const resources = new Set(); scene.traverse((object) => {object.shadow?.dispose?.(); if (object.geometry) resources.add(object.geometry);
      const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
      materials.forEach((item) => resources.add(item)); }); resources.forEach((item) => {if(!modelResources.owns(item))item.dispose();});modelResources.dispose();sharedPadGeometry.clear();hold.dispose(); renderer.dispose(); host.remove(); } };
}
