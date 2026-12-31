// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The English catalogue, one file per area; a key is `<area>.<path>`. English is the
// reference: every other language has a subset of these keys with the same arguments.
import attention from './attention.js'
import importSummary from './importSummary.js'
import places from './places.js'
import runTime from './runTime.js'
import shareCard from './shareCard.js'
import about from './about.js'
import whatsNew from './whatsNew.js'
import newProject from './newProject.js'
import dense from './dense.js'
import depthMaps from './depthMaps.js'
import digitize3d from './digitize3d.js'
import detectFeatures from './detectFeatures.js'
import matchFeatures from './matchFeatures.js'
import metashape from './metashape.js'
import mesh from './mesh.js'
import raster from './raster.js'
import rasterStyle from './rasterStyle.js'
import recommend from './recommend.js'
import reseau from './reseau.js'
import areaMap from './areaMap.js'
import accuracy from './accuracy.js'
import assistant from './assistant.js'
import autoMask from './autoMask.js'
import common from './common.js'
import cloudSection from './cloudSection.js'
import consolePanel from './console.js'
import dialog from './dialog.js'
import evalAccuracy from './evalAccuracy.js'
import evalProducts from './evalProducts.js'
import exportDialog from './export.js'
import fiducialCalibrate from './fiducialCalibrate.js'
import fiducialDetect from './fiducialDetect.js'
import fiducialImport from './fiducialImport.js'
import filterCloud from './filterCloud.js'
import findGcps from './findGcps.js'
import footprints from './footprints.js'
import flags from './flags.js'
import gcpImport from './gcpImport.js'
import gcps from './gcps.js'
import note from './note.js'
import projectCheck from './projectCheck.js'
import history from './history.js'
import glossary from './glossary.js'
import guide from './guide.js'
import importCameras from './importCameras.js'
import importSfm from './importSfm.js'
import importLayer from './importLayer.js'
import importRaster from './importRaster.js'
import importWarn from './importWarn.js'
import importVideo from './importVideo.js'
import toolbox from './toolbox.js'
import mapLayers from './mapLayers.js'
import mask from './mask.js'
import maskManager from './maskManager.js'
import matchList from './matchList.js'
import optimizeCameras from './optimizeCameras.js'
import fieldCheck from './fieldCheck.js'
import loading from './loading.js'
import productInfo from './productInfo.js'
import projectPicker from './projectPicker.js'
import projectSettings from './projectSettings.js'
import sensorTable from './sensorTable.js'
import stoppedRun from './stoppedRun.js'
import quality from './quality.js'
import qualityExport from './qualityExport.js'
import readText from './readText.js'
import rebuild from './rebuild.js'
import reflectance from './reflectance.js'
import report from './report.js'
import ribbon from './ribbon.js'
import scaleBars from './scaleBars.js'
import referenceDem from './referenceDem.js'
import sentinel2 from './sentinel2.js'
import settings from './settings.js'
import sidebar from './sidebar.js'
import view3d from './view3d.js'
import viewer from './viewer.js'
import sparse from './sparse.js'
import gradualSelection from './gradualSelection.js'
import normals from './normals.js'
import cloudDistance from './cloudDistance.js'
import decimateMesh from './decimateMesh.js'
import reduceOverlap from './reduceOverlap.js'
import smoothMesh from './smoothMesh.js'
import detectTargets from './detectTargets.js'
import workflowBuilder from './workflowBuilder.js'
import cropCloud from './cropCloud.js'
import crs from './crs.js'
import transformCloud from './transformCloud.js'
import alignIcp from './alignIcp.js'
import classifyGround from './classifyGround.js'
import cleanMesh from './cleanMesh.js'
import contours from './contours.js'
import clipRaster from './clipRaster.js'
import webPage from './webPage.js'
import terrain from './terrain.js'
import coregister from './coregister.js'
import georeference from './georeference.js'
import progress from './progress.js'
import productStatus from './productStatus.js'
import productStyle from './productStyle.js'
import textureMesh from './textureMesh.js'
import systemInfo from './systemInfo.js'
import imageMenu from './imageMenu.js'
import imageTable from './imageTable.js'
import alignPairs from './alignPairs.js'
import featureImport from './featureImport.js'
import panoramic from './panoramic.js'
import poseTable from './poseTable.js'
import cloudStyle from './cloudStyle.js'
import modelDownload from './modelDownload.js'
import metadataTable from './metadataTable.js'
import toast from './toast.js'
import error from './error.js'
import ask from './ask.js'
import shortcuts from './shortcuts.js'

export default {
  attention,
  importSummary,
  places,
  runTime,
  shareCard,
  whatsNew,
  newProject,
  dense,
  depthMaps,
  digitize3d,
  detectFeatures,
  matchFeatures,
  metashape,
  mesh,
  raster,
  rasterStyle,
  recommend,
  reseau,
  about,
  areaMap,
  accuracy,
  assistant,
  autoMask,
  common,
  cloudSection,
  console: consolePanel,
  dialog,
  error,
  ask,
  shortcuts,
  evalAccuracy,
  evalProducts,
  export: exportDialog,
  fiducialCalibrate,
  fiducialDetect,
  fiducialImport,
  filterCloud,
  findGcps,
  footprints,
  flags,
  gcpImport,
  gcps,
  note,
  projectCheck,
  history,
  glossary,
  guide,
  importCameras,
  importSfm,
  importLayer,
  importRaster,
  importWarn,
  importVideo,
  toolbox,
  mapLayers,
  mask,
  maskManager,
  matchList,
  optimizeCameras,
  fieldCheck,
  loading,
  productInfo,
  projectPicker,
  projectSettings,
  sensorTable,
  stoppedRun,
  quality,
  qualityExport,
  readText,
  rebuild,
  reflectance,
  report,
  ribbon,
  scaleBars,
  referenceDem,
  sentinel2,
  settings,
  sidebar,
  sparse,
  view3d,
  viewer,
  gradualSelection,
  normals,
  cloudDistance,
  decimateMesh,
  reduceOverlap,
  smoothMesh,
  detectTargets,
  workflowBuilder,
  cropCloud,
  crs,
  transformCloud,
  alignIcp,
  classifyGround,
  cleanMesh,
  contours,
  clipRaster,
  webPage,
  terrain,
  coregister,
  georeference,
  progress,
  productStatus,
  productStyle,
  textureMesh,
  systemInfo,
  imageMenu,
  imageTable,
  alignPairs,
  featureImport,
  panoramic,
  poseTable,
  cloudStyle,
  modelDownload,
  metadataTable,
  toast,
}
