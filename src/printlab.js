import './editor.css'
import './refinement.css'
import html2canvas from 'html2canvas'
import jsPDF from 'jspdf'
import * as pdfjsLib from 'pdfjs-dist'
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

const MM=3
const state={unit:'mm',zoom:.78,grid:true,snap:true,gridSize:10,items:[],guidesX:[],guidesY:[],selected:null}
const $=s=>document.querySelector(s)

$('#app').innerHTML=`<header class="topbar"><div class="brand"><span class="brand-mark">P</span><strong>PrintLab</strong></div><div class="top-actions"><button id="printBtn" class="ghost">Print</button><button id="exportBtn" class="primary">Export ▾</button><div class="export-menu" id="exportMenu"><button data-export="pdf">PDF</button><button data-export="png">PNG</button></div></div></header><main class="workspace"><aside class="sidebar"><section><h3>Page</h3><label>Format<select id="pagePreset"><option>A4</option><option>A5</option><option>Letter</option></select></label><label>Layout<select id="layoutPreset"><option value="none">None</option><option value="a5">A4 → 2 × A5</option><option value="a6">A4 → 4 × A6</option></select></label><label>Orientation<select id="orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label></section><section><h3>Insert</h3><div class="insert-grid"><button id="importBtn">↥<span>PDF / Image</span></button><button id="textBtn">T<span>Text</span></button><button id="topBtn">↑<span>TOP</span></button><button id="fragileBtn">◇<span>Fragile</span></button></div><input id="fileInput" type="file" accept="image/*,.pdf" hidden></section><section><h3>Grid & guides</h3><label class="check"><input id="showGrid" type="checkbox" checked> Show grid</label><label class="check"><input id="snapGrid" type="checkbox" checked> Snap</label><label>Grid size<div class="field-unit"><input id="gridSize" type="number" value="10"><b id="gridUnit">mm</b></div></label><div class="guide-actions"><button id="addGuideX">＋ Vertical</button><button id="addGuideY">＋ Horizontal</button></div><div id="guideList"></div></section><section><h3>Properties</h3><div id="properties"><p class="empty">Select an object</p></div></section></aside><section class="canvas-area"><div class="canvas-toolbar"><div class="units"><button data-unit="mm" class="active">mm</button><button data-unit="px">px</button></div><div class="zoom"><button id="zoomOut">−</button><input id="zoomRange" type="range" min="35" max="150" value="78"><span id="zoomLabel">78%</span><button id="zoomIn">＋</button></div></div><div class="ruler-stage"><div class="corner"></div><div class="ruler top-ruler" id="topRuler"></div><div class="ruler left-ruler" id="leftRuler"></div><div class="page-shell" id="pageShell"><div class="page" id="page"></div></div></div></section></main>`

const page=$('#page'),shell=$('#pageShell')
const val=n=>state.unit==='mm'?+(n/MM).toFixed(2):Math.round(n)
const fromUnit=n=>state.unit==='mm'?n*MM:n

function pageSize(){let w=210,h=297;if($('#pagePreset').value==='A5'){w=148.5;h=210}if($('#pagePreset').value==='Letter'){w=215.9;h=279.4}if($('#orientation').value==='landscape')[w,h]=[h,w];return{w:w*MM,h:h*MM}}
function applySize(){const s=pageSize();page.style.width=s.w+'px';page.style.height=s.h+'px';shell.style.width=s.w+'px';shell.style.height=s.h+'px';renderRulers();renderGuides();renderLayout();renderGrid()}
function renderGrid(){page.classList.toggle('grid-visible',state.grid);page.style.setProperty('--grid-size',fromUnit(state.gridSize)+'px')}
function renderRulers(){const s=pageSize(),top=$('#topRuler'),left=$('#leftRuler');top.innerHTML='';left.innerHTML='';top.style.width=s.w*state.zoom+'px';left.style.height=s.h*state.zoom+'px';for(let p=0;p<=s.w;p+=10*MM){const t=document.createElement('span');t.className='tick major';t.style.left=p*state.zoom+'px';t.dataset.pos=val(p);top.append(t)}for(let p=0;p<=s.h;p+=10*MM){const t=document.createElement('span');t.className='tick major horizontal';t.style.top=p*state.zoom+'px';t.dataset.pos=val(p);left.append(t)}top.insertAdjacentHTML('beforeend','<span class="cursor-mark cursor-x"></span>');left.insertAdjacentHTML('beforeend','<span class="cursor-mark cursor-y"></span>')}
function renderLayout(){page.querySelectorAll('.layout-line').forEach(e=>e.remove());const p=$('#layoutPreset').value;if(p==='a5'){const v=$('#orientation').value==='landscape',l=document.createElement('div');l.className='layout-line layout-'+(v?'vertical':'horizontal');l.style[v?'left':'top']='50%';l.style[v?'width':'height']='2px';l.style[v?'height':'width']='100%';page.append(l)}if(p==='a6'){for(const axis of ['vertical','horizontal']){const l=document.createElement('div');l.className='layout-line layout-'+axis;l.style[axis==='vertical'?'left':'top']='50%';l.style[axis==='vertical'?'width':'height']='2px';l.style[axis==='vertical'?'height':'width']='100%';page.append(l)}}}

function snapGuide(n,axis){const s=pageSize(),length=axis==='x'?s.w:s.h,points=[length/4,length/2,length*3/4];if(state.snap){const g=fromUnit(state.gridSize);for(let p=0;p<=length;p+=g)points.push(p)}let best=n,d=Infinity;points.forEach(p=>{const nd=Math.abs(p-n);if(nd<d&&nd<=8){d=nd;best=p}});return Math.max(0,Math.min(length,best))}
function renderGuides(){page.querySelectorAll('.guide').forEach(e=>e.remove());state.guidesX.forEach((p,i)=>{const g=document.createElement('div');g.className='guide guide-y';g.style.left=p+'px';g.dataset.axis='x';g.dataset.index=i;page.append(g)});state.guidesY.forEach((p,i)=>{const g=document.createElement('div');g.className='guide guide-x';g.style.top=p+'px';g.dataset.axis='y';g.dataset.index=i;page.append(g)});const list=$('#guideList');const rows=[...state.guidesX.map((p,i)=>({axis:'x',index:i,p,label:'Vertical'})),...state.guidesY.map((p,i)=>({axis:'y',index:i,p,label:'Horizontal'}))];list.innerHTML=rows.map(r=>`<div class="guide-row" data-axis="${r.axis}" data-index="${r.index}"><span>${r.label}</span><div class="field-unit"><input type="number" value="${val(r.p)}"><b>${state.unit}</b></div><button>×</button></div>`).join('');list.querySelectorAll('.guide-row').forEach(row=>{row.querySelector('input').oninput=e=>{const axis=row.dataset.axis,index=+row.dataset.index,raw=fromUnit(+e.target.value||0),length=axis==='x'?pageSize().w:pageSize().h,p=Math.max(0,Math.min(length,raw));if(axis==='x')state.guidesX[index]=p;else state.guidesY[index]=p;renderGuides()};row.querySelector('button').onclick=()=>{const axis=row.dataset.axis,index=+row.dataset.index;if(axis==='x')state.guidesX.splice(index,1);else state.guidesY.splice(index,1);renderGuides()}})}

function selected(){return state.items.find(i=>i.id===state.selected)}
function renderItems(){
  page.querySelectorAll('.canvas-item').forEach(e=>e.remove())
  state.items.forEach(item=>{
    const el=document.createElement('div')
    el.className='canvas-item '+(item.id===state.selected?'selected ':'')+(item.cropping?'cropping':'')
    el.dataset.id=item.id
    el.style.cssText=`left:${item.x}px;top:${item.y}px;width:${item.w}px;height:${item.h}px;transform:rotate(${item.r||0}deg)`

    if(item.type==='text')el.innerHTML=`<div class="text-content" style="font-size:${item.font}px;color:${item.color}">${item.text}</div>`
    if(item.type==='top')el.innerHTML='<div class="preset"><strong>TOP</strong></div>'
    if(item.type==='fragile')el.innerHTML='<div class="preset"><strong>FRAGILE</strong></div>'

    if(item.type==='image'){
      const c=item.crop||{x:0,y:0,w:1,h:1}
      if(item.cropping){
        el.innerHTML=`<div class="image-window crop-editor"><img class="crop-source" src="${item.originalSrc||item.src}"><div class="crop-selection" style="left:${c.x*100}%;top:${c.y*100}%;width:${c.w*100}%;height:${c.h*100}%"><span class="crop-handle crop-tl"></span><span class="crop-handle crop-tr"></span><span class="crop-handle crop-bl"></span><span class="crop-handle crop-br"></span></div></div>`
      }else{
        el.innerHTML=`<div class="image-window"><div class="cropped-image" style="background-image:url('${item.originalSrc||item.src}');background-size:${100/c.w}% ${100/c.h}%;background-position:${-c.x/c.w*100}% ${-c.y/c.h*100}%"></div></div>`
      }
    }

    if(item.id===state.selected){
      el.insertAdjacentHTML('beforeend','<span class="handle tl"></span><span class="handle tr"></span><span class="handle bl"></span><span class="handle br"></span><span class="rotate-handle"></span>')
    }
    page.append(el)
  })
}

function renderProperties(){const item=selected(),box=$('#properties');if(!item){box.innerHTML='<p class="empty">Select an object</p>';return}box.innerHTML=`<div class="props-grid"><label>X<div class="field-unit"><input id="px" type="number" value="${val(item.x)}"><b>${state.unit}</b></div></label><label>Y<div class="field-unit"><input id="py" type="number" value="${val(item.y)}"><b>${state.unit}</b></div></label><label>W<div class="field-unit"><input id="pw" type="number" value="${val(item.w)}"><b>${state.unit}</b></div></label><label>H<div class="field-unit"><input id="ph" type="number" value="${val(item.h)}"><b>${state.unit}</b></div></label></div>${item.type==='text'?'<label>Text<input id="ptext" type="text"></label>':''}${item.type==='image'?`<button class="crop-button" id="cropBtn">${item.cropping?'Finish crop':'Crop image'}</button><div class="crop-controls"><label>Left %<input id="cropLeft" type="number" value="${Math.round((item.crop?.x||0)*100)}"></label><label>Top %<input id="cropTop" type="number" value="${Math.round((item.crop?.y||0)*100)}"></label><label>Right margin %<input id="cropRight" type="number" value="${Math.round((1-(item.crop?.x||0)-(item.crop?.w||1))*100)}"></label><label>Bottom margin %<input id="cropBottom" type="number" value="${Math.round((1-(item.crop?.y||0)-(item.crop?.h||1))*100)}"></label></div>`:''}<label>Rotation<div class="field-unit"><input id="prot" type="number" value="${item.r||0}"><b>°</b></div></label><button class="crop-button" id="deleteBtn" style="color:#d64747">Delete item</button>`;[['px','x'],['py','y'],['pw','w'],['ph','h']].forEach(([id,key])=>{$('#'+id).oninput=e=>{item[key]=fromUnit(+e.target.value||0);renderItems()}});if(item.type==='text'){$('#ptext').value=item.text;$('#ptext').oninput=e=>{item.text=e.target.value;renderItems()}}if(item.type==='image'){$('#cropBtn').onclick=()=>{if(item.cropping){const c=item.crop||{x:0,y:0,w:1,h:1},ff=item.fullFrame||{x:item.x,y:item.y,w:item.w,h:item.h};item.fullFrame={...ff};item.crop={...c};item.x=ff.x+ff.w*c.x;item.y=ff.y+ff.h*c.y;item.w=ff.w*c.w;item.h=ff.h*c.h;item.cropping=false}else{item.fullFrame={x:item.x,y:item.y,w:item.w,h:item.h};item.crop=item.crop||{x:0,y:0,w:1,h:1};item.cropping=true}renderItems();renderProperties()};for(const id of ['cropLeft','cropTop','cropRight','cropBottom'])$('#'+id).oninput=()=>{const l=(+$('#cropLeft').value||0)/100,t=(+$('#cropTop').value||0)/100,r=1-(+$('#cropRight').value||0)/100,b=1-(+$('#cropBottom').value||0)/100;item.crop={x:Math.max(0,l),y:Math.max(0,t),w:Math.max(.05,r-l),h:Math.max(.05,b-t)};renderItems()}}$('#prot').oninput=e=>{item.r=+e.target.value||0;renderItems()};$('#deleteBtn').onclick=()=>{state.items=state.items.filter(i=>i.id!==item.id);state.selected=null;renderItems();renderProperties()}}

let drag=null
page.addEventListener('pointerdown',e=>{const guide=e.target.closest('.guide');if(guide){const axis=guide.dataset.axis,index=+guide.dataset.index,rect=page.getBoundingClientRect();drag={guide:true,axis,index,scale:axis==='x'?rect.width/pageSize().w:rect.height/pageSize().h};e.preventDefault();return}const el=e.target.closest('.canvas-item');if(!el){state.selected=null;renderItems();renderProperties();return}const item=state.items.find(i=>i.id===el.dataset.id);if(!item)return;state.selected=item.id;const rect=page.getBoundingClientRect(),resize=e.target.closest('.handle');let resizeInfo=null;if(resize){const angle=(item.r||0)*Math.PI/180,c=Math.cos(angle),sn=Math.sin(angle),sx=resize.classList.contains('l')?-1:1,sy=resize.classList.contains('t')?-1:1,center={x:item.x+item.w/2,y:item.y+item.h/2},opposite={x:-sx*item.w/2,y:-sy*item.h/2},handle={x:sx*item.w/2,y:sy*item.h/2};resizeInfo={sx,sy,c,sn,anchor:{x:center.x+c*opposite.x-sn*opposite.y,y:center.y+sn*opposite.x+c*opposite.y},handle:{x:center.x+c*handle.x-sn*handle.y,y:center.y+sn*handle.x+c*handle.y}}}drag={item,crop:e.target.closest('.crop-handle'),cropMove:e.target.closest('.crop-selection'),resize,rotate:e.target.closest('.rotate-handle'),resizeInfo,ox:e.clientX,oy:e.clientY,startX:item.x,startY:item.y,startW:item.w,startH:item.h,startR:item.r||0,startCrop:{...(item.crop||{x:0,y:0,w:1,h:1})},scale:rect.width/pageSize().w};renderItems();renderProperties();e.preventDefault()})
window.addEventListener('pointermove',e=>{if(!drag)return;if(drag.guide){const rect=page.getBoundingClientRect(),pos=drag.axis==='x'?(e.clientX-rect.left)/drag.scale:(e.clientY-rect.top)/drag.scale,p=snapGuide(pos,drag.axis);if(drag.axis==='x')state.guidesX[drag.index]=p;else state.guidesY[drag.index]=p;renderGuides();return}const dx=(e.clientX-drag.ox)/drag.scale,dy=(e.clientY-drag.oy)/drag.scale;if(drag.rotate){drag.item.r=(drag.startR+dx*.35)%360}else if(drag.crop){const s=drag.startCrop,dxn=dx/drag.item.w,dyn=dy/drag.item.h;let x=s.x,y=s.y,w=s.w,h=s.h;if(drag.crop.classList.contains('crop-tl')){x=Math.max(0,Math.min(s.x+s.w-.05,s.x+dxn));y=Math.max(0,Math.min(s.y+s.h-.05,s.y+dyn));w=s.w-(x-s.x);h=s.h-(y-s.y)}if(drag.crop.classList.contains('crop-tr')){y=Math.max(0,Math.min(s.y+s.h-.05,s.y+dyn));w=Math.max(.05,Math.min(1-s.x,s.w+dxn));h=s.h-(y-s.y)}if(drag.crop.classList.contains('crop-bl')){x=Math.max(0,Math.min(s.x+s.w-.05,s.x+dxn));w=s.w-(x-s.x);h=Math.max(.05,Math.min(1-s.y,s.h+dyn))}if(drag.crop.classList.contains('crop-br')){w=Math.max(.05,Math.min(1-s.x,s.w+dxn));h=Math.max(.05,Math.min(1-s.y,s.h+dyn))}drag.item.crop={x,y,w,h}}else if(drag.cropMove){const s=drag.startCrop,dxn=dx/drag.item.w,dyn=dy/drag.item.h,x=Math.max(0,Math.min(1-s.w,s.x+dxn)),y=Math.max(0,Math.min(1-s.h,s.y+dyn));drag.item.crop={...s,x,y}}else if(drag.resize&&drag.resizeInfo){const ri=drag.resizeInfo,worldHandle={x:ri.handle.x+(e.clientX-drag.ox)/drag.scale,y:ri.handle.y+(e.clientY-drag.oy)/drag.scale},vx=worldHandle.x-ri.anchor.x,vy=worldHandle.y-ri.anchor.y,localX=ri.c*vx+ri.sn*vy,localY=-ri.sn*vx+ri.c*vy,newW=Math.max(20,ri.sx*localX),newH=Math.max(20,ri.sy*localY),newCenter={x:ri.anchor.x+ri.c*(ri.sx*newW/2)-ri.sn*(ri.sy*newH/2),y:ri.anchor.y+ri.sn*(ri.sx*newW/2)+ri.c*(ri.sy*newH/2)};drag.item.w=newW;drag.item.h=newH;drag.item.x=newCenter.x-newW/2;drag.item.y=newCenter.y-newH/2}else{drag.item.x=drag.startX+dx;drag.item.y=drag.startY+dy}updateDraggedElement(drag.item)})
window.addEventListener('pointerup',()=>drag=null)

for(const [ruler,axis] of [[$('#topRuler'),'x'],[$('#leftRuler'),'y']])ruler.addEventListener('pointerdown',e=>{const rect=page.getBoundingClientRect(),pos=axis==='x'?e.clientX-rect.left:e.clientY-rect.top,scale=axis==='x'?rect.width/pageSize().w:rect.height/pageSize().h,p=snapGuide(pos/scale,axis),index=axis==='x'?state.guidesX.push(p)-1:state.guidesY.push(p)-1;drag={guide:true,axis,index,scale};renderGuides();e.preventDefault()})

$('.canvas-area').addEventListener('pointermove',e=>{const rect=page.getBoundingClientRect(),tx=$('.cursor-x'),ly=$('.cursor-y');if(tx){tx.style.display='block';tx.style.left=Math.max(0,Math.min(rect.width,e.clientX-rect.left))+'px'}if(ly){ly.style.display='block';ly.style.top=Math.max(0,Math.min(rect.height,e.clientY-rect.top))+'px'}})

$('#addGuideX').onclick=()=>{state.guidesX.push(pageSize().w/2);renderGuides()}
$('#addGuideY').onclick=()=>{state.guidesY.push(pageSize().h/2);renderGuides()}
$('#showGrid').onchange=e=>{state.grid=e.target.checked;renderGrid()}
$('#snapGrid').onchange=e=>state.snap=e.target.checked
$('#gridSize').oninput=e=>{state.gridSize=+e.target.value||10;renderGrid()}
$('#pagePreset').onchange=applySize
$('#orientation').onchange=applySize
$('#layoutPreset').onchange=renderLayout
document.querySelectorAll('[data-unit]').forEach(b=>b.onclick=()=>{state.unit=b.dataset.unit;document.querySelectorAll('[data-unit]').forEach(x=>x.classList.toggle('active',x===b));$('#gridUnit').textContent=state.unit;renderRulers();renderGuides();renderProperties()})
function setZoom(z){state.zoom=Math.max(.35,Math.min(1.5,z));shell.style.transform=`scale(${state.zoom})`;shell.style.transformOrigin='top left';$('#zoomLabel').textContent=Math.round(state.zoom*100)+'%';$('#zoomRange').value=Math.round(state.zoom*100);renderRulers()}
$('#zoomOut').onclick=()=>setZoom(state.zoom-.1)
$('#zoomIn').onclick=()=>setZoom(state.zoom+.1)
$('#zoomRange').oninput=e=>setZoom(+e.target.value/100)

$('#textBtn').onclick=()=>{const i={id:crypto.randomUUID(),type:'text',x:100,y:100,w:240,h:50,text:'Enter text',font:18,color:'#111827',r:0};state.items.push(i);state.selected=i.id;renderItems();renderProperties()}
$('#topBtn').onclick=()=>{const i={id:crypto.randomUUID(),type:'top',x:100,y:100,w:180,h:135,r:0};state.items.push(i);state.selected=i.id;renderItems();renderProperties()}
$('#fragileBtn').onclick=()=>{const i={id:crypto.randomUUID(),type:'fragile',x:100,y:100,w:180,h:135,r:0};state.items.push(i);state.selected=i.id;renderItems();renderProperties()}
$('#importBtn').onclick=()=>$('#fileInput').click()
$('#fileInput').onchange=async e=>{const file=e.target.files[0];if(!file)return;if(file.type==='application/pdf'||file.name.toLowerCase().endsWith('.pdf')){const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise,p=await pdf.getPage(1),viewport=p.getViewport({scale:1.5}),canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;await p.render({canvasContext:canvas.getContext('2d'),viewport}).promise;const i={id:crypto.randomUUID(),type:'image',src:canvas.toDataURL('image/png'),originalSrc:canvas.toDataURL('image/png'),fullFrame:{x:60,y:60,w:240,h:320},x:60,y:60,w:240,h:320,r:0,crop:{x:0,y:0,w:1,h:1}};state.items.push(i);state.selected=i.id;renderItems();renderProperties()}else{const r=new FileReader();r.onload=()=>{const img=new Image();img.onload=()=>{const w=Math.min(300,500),h=w*img.height/img.width,i={id:crypto.randomUUID(),type:'image',src:r.result,originalSrc:r.result,fullFrame:{x:80,y:80,w,h},x:80,y:80,w:h,r:0,crop:{x:0,y:0,w:1,h:1}};state.items.push(i);state.selected=i.id;renderItems();renderProperties()};img.src=r.result};r.readAsDataURL(file)}e.target.value=''}

$('#printBtn').onclick=()=>window.print()
$('#exportBtn').onclick=()=>$('#exportMenu').classList.toggle('open')
document.querySelectorAll('[data-export]').forEach(b=>b.onclick=()=>{page.querySelectorAll('.guide,.layout-line').forEach(e=>e.style.visibility='hidden');html2canvas(page,{scale:3,useCORS:true,backgroundColor:'#fff'}).then(canvas=>{page.querySelectorAll('.guide,.layout-line').forEach(e=>e.style.visibility='');if(b.dataset.export==='png'){const a=document.createElement('a');a.download='print-layout.png';a.href=canvas.toDataURL('image/png');a.click()}else{const pdf=new jsPDF({orientation:pageSize().w>pageSize().h?'l':'p',unit:'mm',format:'a4'}),pw=pdf.internal.pageSize.getWidth(),ph=pdf.internal.pageSize.getHeight();pdf.addImage(canvas.toDataURL('image/png'),'PNG',0,0,pw,ph);pdf.save('print-layout.pdf')}})})

applySize();renderGrid();renderGuides();setZoom(.78)

function updateDraggedElement(item){const el=[...page.querySelectorAll('.canvas-item')].find(n=>n.dataset.id===item.id);if(!el)return;el.style.left=item.x+'px';el.style.top=item.y+'px';el.style.width=item.w+'px';el.style.height=item.h+'px';el.style.transform=`rotate(${item.r||0}deg)`;if(item.cropping){const s=item.crop||{x:0,y:0,w:1,h:1},sel=el.querySelector('.crop-selection');if(sel)sel.style.cssText=`left:${s.x*100}%;top:${s.y*100}%;width:${s.w*100}%;height:${s.h*100}%`}}document.addEventListener('click',e=>{if(e.target?.id!=='cropBtn')return
  const item=selected(); if(!item||item.type!=='image')return
  e.preventDefault();e.stopPropagation()

  if(item.cropping){
    const c=item.crop||{x:0,y:0,w:1,h:1}
    const ff=item.fullFrame||{x:item.x,y:item.y,w:item.w,h:item.h}
    item.fullFrame={...ff}
    item.crop={...c}
    item.x=ff.x+ff.w*c.x
    item.y=ff.y+ff.h*c.y
    item.w=ff.w*c.w
    item.h=ff.h*c.h
    item.cropping=false
  }else{
    const c=item.crop||{x:0,y:0,w:1,h:1}
    let ff=item.fullFrame

    if(c.w<1||c.h<1||c.x>0||c.y>0){
      ff={
        x:item.x-item.w*c.x/c.w,
        y:item.y-item.h*c.y/c.h,
        w:item.w/c.w,
        h:item.h/c.h
      }
    }else{
      ff={x:item.x,y:item.y,w:item.w,h:item.h}
    }

    item.fullFrame={...ff}
    item.crop={...c}
    item.x=ff.x
    item.y=ff.y
    item.w=ff.w
    item.h=ff.h
    item.cropping=true
  }

  renderItems();renderProperties()
},true)
