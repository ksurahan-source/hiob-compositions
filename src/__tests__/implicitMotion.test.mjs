import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import React from 'react';
import * as remotion from 'remotion';

const entry=fileURLToPath(new URL('../TimelineCompositionV2.tsx',import.meta.url));
let currentFrame=0;
let canvas={width:1080,height:1920};
const cache=new Map();
// Execute the actual composition and its local helpers, substituting only the
// Remotion frame context and network font loading. No rendering logic is copied.
function load(file) {
  if(cache.has(file))return cache.get(file).exports;
  const module={exports:{}};
  cache.set(file,module);
  const require=createRequire(file);
  const source=fs.readFileSync(file,'utf8')+(file===entry?'\nexports.clipUnderTest = ClipRenderer;':'');
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
    jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
  const mockedRequire=(name)=>{
    if(name==='react')return {...React,useContext:context=>context._currentValue,useMemo:compute=>compute()};
    if(name==='remotion')return {...remotion,useCurrentFrame:()=>currentFrame,
      useVideoConfig:()=>({fps:30,...canvas,durationInFrames:75})};
    if(name.startsWith('@remotion/google-fonts/'))return {loadFont:()=>({fontFamily:'Test font'})};
    if(name==='@remotion/gif')return {Gif:'gif'};
    const local=name.startsWith('.')?path.resolve(path.dirname(file),name):null;
    const resolved=local?[local,local+'.ts',local+'.tsx',local+'.mjs',path.join(local,'index.ts')]
      .find(candidate=>fs.existsSync(candidate)&&fs.statSync(candidate).isFile()):require.resolve(name);
    if(!resolved)throw new Error('Cannot resolve '+name+' from '+file);
    if(/\.(?:tsx?|mjs)$/.test(resolved))return load(resolved);
    return require(name);
  };
  vm.runInNewContext(code,{module,exports:module.exports,require:mockedRequire,console,
    __filename:file,__dirname:path.dirname(file)},{filename:file});
  return module.exports;
}
const {clipUnderTest,SharedEditorPreviewComposition,TimelineCompositionV2}=load(entry);
const base={id:'unanimated-personless-cut',trackKind:'video',assetKind:'image',
  url:'fixture.png',startMs:0,durationMs:2500,transforms:{x:0,y:0,scale:1,rotation:0,opacity:1},
  effects:[],keyframes:[],attributes:{}};
function style(clip,frame) {
  currentFrame=frame;
  return clipUnderTest({clip,mix:{voice:1,music:.15,sfx:.6},proofCutawayWindows:[],voiceWindows:[]}).props.style;
}
for(const [label,patch] of [
  ['image without animation',{}],
  ['video without animation',{assetKind:'video',url:'fixture.mp4'}],
  ['cover framing',{attributes:{fit:'cover'}}],
  ['contain framing',{attributes:{fit:'contain'}}],
  ['manual crop',{transforms:{...base.transforms,scale:1.42,y:-.42}}],
  ['subshot framing',{attributes:{subshot_count:3,subshot_index:1},transforms:{...base.transforms,scale:1.2}}],
  ['hook visual',{attributes:{scene_type:'hook'}}],
  ['rotation keyframe only',{keyframes:[{property:'rotation',timeMs:0,value:5}]}],
  ['opacity keyframe only',{keyframes:[{property:'opacity',timeMs:0,value:.8}]}],
])test(label+' has no implicit spatial motion',()=>{
  const clip={...base,...patch},first=style(clip,0);
  for(const frame of [1,7,15,36,38,39,47,74]){
    assert.equal(style(clip,frame).transform,first.transform,`unexpected movement at frame ${frame}`);
    assert.equal(style(clip,frame).opacity,first.opacity,`unexpected entrance at frame ${frame}`);
  }
});
test('explicit scale keyframes still animate',()=>{
  const clip={...base,keyframes:[{property:'scale',timeMs:0,value:1},{property:'scale',timeMs:2500,value:1.2}]};
  assert.notEqual(style(clip,0).transform,style(clip,39).transform);
});
for(const kind of ['ken-burns','zoom-in','zoom-out'])test('explicit '+kind+' still animates',()=>{
  const clip={...base,effects:[{kind,params:{}}]};
  assert.notEqual(style(clip,0).transform,style(clip,39).transform);
});

test('shared titles and captions keep their intended anchors and fit saved canvas sizes', () => {
  currentFrame=22;
  const textClip=kind=>({...base,trackKind:kind,assetKind:null,url:null,textContent:'연결할 프로젝트를 선택하세요.'});
  const render=kind=>clipUnderTest({clip:textClip(kind),mix:{},proofCutawayWindows:[],voiceWindows:[]});
  try {
    for(const [width,height] of [[1280,720],[1080,1080],[720,1280],[1080,1920]]) {
      canvas={width,height};
      const caption=render('caption');
      const painted=caption.type(caption.props);
      const box=painted.props.style;
      assert.ok(box.left>=0 && box.left+box.width<=width && box.top>=0 && box.top+box.height<=height, JSON.stringify({width,height,box}));
      assert.equal(box.top,970*height/1920);
      assert.equal(box.width,980*width/1080);
      const scale=Math.min(width/1080,height/1920);
      const title=render('title');
      assert.equal(title.props.style.padding,118*height/1920+'px '+90*width/1080+'px 0 '+90*width/1080+'px');
      assert.equal(title.props.children.props.style.fontSize,88*scale);
    }
  } finally { canvas={width:1080,height:1920}; }
});


const guideCut=(id,startMs,inMs,extra={})=>({...base,id,startMs,inMs,outMs:inMs+4000,durationMs:4000,
  assetKind:'video',url:'guide.mp4',zIndex:0,volume:0.7,attributes:{label:'장면 '+id,fit:'contain'},...extra});

function mountedSequences(clips, component=SharedEditorPreviewComposition) {
  const shell=component({width:1080,height:1920,durationMs:12000,fps:30,clips,mix:{}});
  const provider=shell.type(shell.props);
  return provider.props.children.props.children[0];
}

test('three consecutive four-second source cuts share a video decoder while other tracks retain their timings',()=>{
  const videos=[guideCut('a',0,1000),guideCut('b',4000,5000),guideCut('c',8000,9000)];
  const caption={...base,id:'caption',startMs:4000,durationMs:4000,assetKind:undefined,trackKind:'caption',url:undefined,textContent:'안내'};
  const audio={...base,id:'audio',startMs:3000,durationMs:6000,assetKind:'audio',trackKind:'music',url:'music.mp3'};
  const sequences=mountedSequences([...videos,caption,audio]);
  const visual=sequences.filter(s=>s.props.children[0].props.clip.trackKind==='video');
  assert.equal(visual.length,1);
  assert.equal(visual[0].props.from,0);
  assert.equal(visual[0].props.durationInFrames,360);
  const clip=visual[0].props.children[0].props.clip;
  assert.equal(clip.inMs,1000);
  assert.equal(clip.outMs,13000);
  assert.equal(clip.volume,0.7);
  assert.equal(clip.attributes.fit,'contain');
  assert.equal(sequences.find(s=>s.key==='caption').props.from,120);
  assert.equal(sequences.find(s=>s.key==='audio').props.durationInFrames,180);
  assert.equal(videos[0].durationMs,4000);
  assert.equal(mountedSequences(videos,TimelineCompositionV2).length,3);
});

test('non-contiguous source and timed or altered edits keep separate clocks and predecode before the cut',()=>{
  for(const change of [{inMs:0},{url:'other.mp4'},{startMs:4300},{volume:0},
    {transforms:{...base.transforms,scale:1.2}},{effects:[{kind:'fade-out'}]},
    {keyframes:[{property:'scale',timeMs:0,value:1}]},{attributes:{speed:2}}]) {
    const next=guideCut('b',4000,4000,change);
    const sequences=mountedSequences([guideCut('a',0,0),next]);
    assert.equal(sequences.length,2,JSON.stringify(change));
    assert.ok(sequences[1].props.premountFor>0 && sequences[1].props.premountFor<=30,'at most one second of lookahead');
    assert.equal(sequences[1].props.children[0].props.clip,next);
  }
  const short=guideCut('short',0,0,{outMs:3000});
  assert.equal(mountedSequences([short,guideCut('b',4000,4000)]).length,2);
  // Each separate 50ms window lasts two frames at 30fps; a single 100ms window lasts only three.
  const shortCuts=[guideCut('a',0,0,{durationMs:50,outMs:50}),guideCut('b',50,50,{durationMs:50,outMs:100})];
  assert.equal(mountedSequences(shortCuts).length,2);
});
