/* Pixoo 64 Enhanced – local, dependency-free Home Assistant panel. */
const clone = value => JSON.parse(JSON.stringify(value));
const clamp = (value, low, high) => Math.max(low, Math.min(high, Number(value) || 0));
const pair = (v, lo, hi) => Array.isArray(v) && v.length === 2 &&
  v.every(n => Number.isInteger(n) && n >= lo && n <= hi);
const rgb = v => Array.isArray(v) && v.length === 3 && v.every(n => Number.isInteger(n) && n >= 0 && n <= 255);
const hex = v => '#' + (rgb(v) ? v : [255,255,255]).map(n => n.toString(16).padStart(2,'0')).join('');
const fromHex = v => [1,3,5].map(i => parseInt(v.slice(i,i+2),16));
const graphic = p => ['components','custom'].includes(String(p?.page_type).toLowerCase());
const clock = p => String(p?.page_type).toLowerCase() === 'clock';
const editable = c => pair(c?.position,0,63) && rgb(c?.color) &&
  (c.type === 'text' && typeof c.content === 'string' ||
   c.type === 'rectangle' && pair(c.size,1,64) && c.position.every((v,i)=>v+c.size[i]<=64) &&
   (c.filled === undefined || typeof c.filled === 'boolean'));
const pageLabel = (p,i) => `${i+1}. ${clock(p) ? 'Clock' : graphic(p) ? 'Graphic' : p?.page_type || 'Unknown'}`;
const make = (tag, text, cls) => { const n=document.createElement(tag); if(text!==undefined)n.textContent=text; if(cls)n.className=cls; return n; };

class PixooEnhancedEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode:'open'});
    this.entries=[]; this.entry=null; this.pages=[]; this.pageIndex=0; this.componentIndex=-1;
    this.dirty=false; this.busy=false; this.loaded=false; this.status=''; this.drag=null;
    this.shadowRoot.innerHTML=`
      <style>
        :host{display:block;background:var(--primary-background-color,#10151b);color:var(--primary-text-color,#e8eef4);min-height:100%;font:14px var(--paper-font-body1_-_font-family,system-ui,sans-serif)}
        *{box-sizing:border-box} button,input,select,textarea{font:inherit;color:inherit}
        .header{display:flex;align-items:center;gap:12px;padding:12px 20px;background:var(--app-header-background-color,var(--card-background-color,#18212c));border-bottom:1px solid var(--divider-color,#36404b)}
        h1{font-size:21px;margin:0;font-weight:600}.header select{margin-left:auto;max-width:40%}
        .wrap{max-width:1380px;margin:auto;padding:20px;display:grid;grid-template-columns:220px minmax(270px,1fr) minmax(250px,340px);gap:16px;align-items:start}
        .card{background:var(--card-background-color,#1b2531);border:1px solid var(--divider-color,#405063);border-radius:14px;padding:16px;min-width:0}
        h2{font-size:15px;font-weight:600;margin:0 0 14px}.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.stack{display:grid;gap:9px}
        button{border:1px solid var(--divider-color,#465366);background:transparent;border-radius:8px;padding:9px 12px;cursor:pointer}
        button:hover{background:var(--secondary-background-color,#344253)}button:disabled{opacity:.4;cursor:not-allowed}
        button.primary{background:var(--primary-color,#039be5);color:var(--text-primary-color,#fff);border:none;font-weight:600}
        button.active{border-color:var(--primary-color,#00b7df);box-shadow:inset 3px 0 var(--primary-color,#00b7df);background:var(--secondary-background-color,#273645)}
        button.item{display:block;width:100%;text-align:left;overflow-wrap:anywhere}.muted{color:var(--secondary-text-color,#aab6c7);font-size:12px;line-height:1.4}
        .screen{background:#080b10;border:10px solid #202731;border-radius:12px;max-width:480px;aspect-ratio:1;margin:12px auto 18px;box-shadow:0 4px 18px #0005}
        canvas{width:100%;height:100%;display:block;image-rendering:pixelated;touch-action:none;cursor:crosshair}
        label{display:grid;gap:5px;font-size:12px;color:var(--secondary-text-color,#b2becb)}
        input,select,textarea{width:100%;padding:8px;background:var(--secondary-background-color,#263341);border:1px solid var(--divider-color,#415367);border-radius:7px;color:var(--primary-text-color,#fff)}
        input[type=color]{padding:2px;height:36px}input[type=checkbox]{width:auto}textarea{resize:vertical;min-height:65px}
        .cols{display:grid;grid-template-columns:1fr 1fr;gap:8px}.status{max-width:1380px;margin:auto;padding:0 20px 20px;min-height:24px;font-size:13px;overflow-wrap:anywhere}
        .section{border-top:1px solid var(--divider-color,#405063);padding-top:14px;margin-top:14px}.right{display:grid;gap:12px}
        @media(max-width:1000px){.wrap{grid-template-columns:190px minmax(230px,1fr)}.right{grid-column:1/-1;grid-template-columns:repeat(2,minmax(0,1fr))}}
        @media(max-width:600px){.header{padding:10px;gap:6px}.header h1{font-size:17px}.wrap{padding:10px;grid-template-columns:1fr}.right{grid-column:auto;grid-template-columns:1fr}.screen{max-width:350px}}
      </style>
      <div class="header"><ha-menu-button id="menu"></ha-menu-button><h1>Pixoo Editor</h1><select id="devices" aria-label="Pixoo device"></select><button class="primary" id="save">Save</button></div>
      <main class="wrap">
        <section class="card"><h2>Pages</h2><div class="stack" id="pages"></div>
          <div class="row section"><button id="addGraphic">+ Graphic</button><button id="addClock">+ Clock</button></div>
          <div class="row" style="margin-top:8px"><button id="upPage" title="Move page up">↑</button><button id="downPage" title="Move page down">↓</button><button id="deletePage">Remove</button></div>
          <button id="reload" style="margin-top:12px;width:100%">Reload settings</button>
        </section>
        <section class="card">
          <div class="row" style="justify-content:space-between"><h2 style="margin:0">Display preview</h2><span class="muted">64 × 64 pixels</span></div>
          <div class="screen"><canvas id="canvas" width="64" height="64" aria-label="64 by 64 display preview"></canvas></div>
          <div class="row"><button id="addText">+ Text</button><button id="addRect">+ Rectangle</button></div>
          <p class="muted">Drag a selected element or use X/Y coordinates. Font and template rendering are approximate; built-in clocks and advanced graphics are not reproduced here.</p>
        </section>
        <aside class="right"><section class="card"><h2>Page settings</h2><div id="pageSettings" class="stack"></div></section>
        <section class="card"><h2>Elements</h2><div id="elements" class="stack"></div><div id="properties" class="stack section"></div></section></aside>
      </main><div class="status" id="status" role="status" aria-live="polite"></div>`;
    this.$=id=>this.shadowRoot.getElementById(id);
    const click=(id,fn)=>this.$(id).addEventListener('click',fn);
    click('save',()=>this.save());
    click('reload',()=>{if(!this.dirty||confirm('Discard unsaved display edits?'))this.load();});
    click('addGraphic',()=>this.addPage({page_type:'components',duration:15,enabled:true,components:[]}));
    click('addClock',()=>this.addPage({page_type:'clock',id:182,duration:15,enabled:true}));
    click('upPage',()=>this.movePage(-1)); click('downPage',()=>this.movePage(1));
    click('deletePage',()=>{if(this.page&&confirm('Remove this page from the draft?')){this.pages.splice(this.pageIndex,1);this.pageIndex=Math.max(0,this.pageIndex-1);this.componentIndex=-1;this.changed();this.render();}});
    click('addText',()=>this.addComponent({type:'text',content:'Hello',font:'PICO_8',position:[4,8],color:[255,255,255]}));
    click('addRect',()=>this.addComponent({type:'rectangle',position:[4,32],size:[32,12],color:[0,180,140],filled:true}));
    this.$('devices').addEventListener('change',e=>{if(this.dirty&&!confirm('Discard unsaved changes and switch device?')){e.target.value=this.entry.entry_id;return;}this.selectEntry(e.target.value);});
    const canvas=this.$('canvas');
    canvas.addEventListener('pointerdown',e=>this.pointerDown(e));canvas.addEventListener('pointermove',e=>this.pointerMove(e));
    canvas.addEventListener('pointerup',()=>this.endDrag());canvas.addEventListener('pointercancel',()=>this.endDrag());
  }
  set hass(hass){this._hass=hass;this.$('menu').hass=hass;if(this.isConnected&&!this.loaded&&!this.busy)this.load();else this.draw();}
  set narrow(v){this.$('menu').narrow=v;}
  connectedCallback(){if(this._hass&&!this.loaded&&!this.busy)this.load();}
  get page(){return this.pages[this.pageIndex];}
  get component(){return graphic(this.page)?this.page.components?.[this.componentIndex]:null;}
  get ready(){return !!this.entry&&!this.busy;}
  setStatus(s){this.status=s;this.$('status').textContent=s;}
  changed(){this.dirty=true;this.setStatus('Unsaved changes');this.buttons();this.draw();}
  buttons(){
    this.shadowRoot.querySelector('.wrap').inert=this.busy;
    this.$('save').disabled=!this.ready||!this.dirty;
    this.$('reload').disabled=this.busy;
    for(const id of ['addGraphic','addClock','devices'])this.$(id).disabled=!this.ready;
    this.$('addGraphic').disabled=!this.ready||this.pages.length>=64;
    this.$('addClock').disabled=this.$('addGraphic').disabled;
    this.$('deletePage').disabled=!this.ready||!this.page;
    this.$('upPage').disabled=!this.ready||this.pageIndex<=0;
    this.$('downPage').disabled=!this.ready||this.pageIndex>=this.pages.length-1;
    this.$('addText').disabled=!this.ready||!graphic(this.page)||!Array.isArray(this.page.components)||this.page.components.length>=100;
    this.$('addRect').disabled=this.$('addText').disabled;
  }
  async load(){
    this.busy=true;this.buttons();this.setStatus('Loading Pixoo settings…');
    try{
      this.entries=await this._hass.callWS({type:'divoom_pixoo/editor/list'});
      this.loaded=true;const selected=this.entries.find(e=>e.entry_id===this.entry?.entry_id)||this.entries[0];
      this.$('devices').replaceChildren(...this.entries.map(e=>{const n=make('option',e.title);n.value=e.entry_id;return n;}));
      if(selected){this.selectEntry(selected.entry_id);this.setStatus('Configuration loaded');}
      else{this.entry=null;this.pages=[];this.dirty=false;this.render();this.setStatus('No Pixoo devices configured. Add one in Devices & services.');}
    }catch(e){this.loaded=true;this.setStatus(`Unable to load: ${e.message||e}`);}
    finally{this.busy=false;this.buttons();}
  }
  selectEntry(id){
    this.entry=this.entries.find(e=>e.entry_id===id)||null;
    this.pages=clone(this.entry?.pages||[]);this.pageIndex=0;this.componentIndex=-1;this.dirty=false;
    this.$('devices').value=id;this.setStatus('Configuration loaded');this.render();
  }
  async save(){
    if(!this.ready||!this.dirty)return;
    this.busy=true;this.buttons();this.setStatus('Saving pages…');
    try{
      const result=await this._hass.callWS({type:'divoom_pixoo/editor/save',entry_id:this.entry.entry_id,revision:this.entry.revision,pages:clone(this.pages)});
      this.entry.pages=clone(this.pages);this.entry.revision=result.revision;this.dirty=false;
      this.setStatus('Saved. Allow the integration a moment to reload its pages.');
    }catch(e){this.setStatus(`Not saved: ${e.message||e}. Your draft remains here.`);}
    finally{this.busy=false;this.buttons();}
  }
  addPage(p){if(!this.ready||this.pages.length>=64)return;this.pages.push(p);this.pageIndex=this.pages.length-1;this.componentIndex=-1;this.changed();this.render();}
  movePage(delta){const n=this.pageIndex+delta;if(!this.ready||n<0||n>=this.pages.length)return;[this.pages[n],this.pages[this.pageIndex]]=[this.pages[this.pageIndex],this.pages[n]];this.pageIndex=n;this.changed();this.render();}
  addComponent(c){if(!this.ready||!graphic(this.page)||!Array.isArray(this.page.components))return;this.page.components.push(c);this.componentIndex=this.page.components.length-1;this.changed();this.render();}
  field(parent,label,value,kind,handler,opts={}){
    const l=make('label',label);const n=make(kind==='textarea'?'textarea':kind==='select'?'select':'input');
    if(kind==='select'){for(const item of opts.options||[]){const op=make('option',item);op.value=item;n.append(op);}}
    else if(kind!=='textarea')n.type=kind;
    if(kind==='checkbox')n.checked=!!value;else n.value=value??'';
    for(const k of ['min','max','step','maxLength','placeholder','list'])if(opts[k]!==undefined)n[k==='list'?'id':k]=opts[k];
    if(opts.list){n.removeAttribute('id');n.setAttribute('list',opts.list);}
    n.disabled=this.busy;
    n.addEventListener(kind==='checkbox'||kind==='select'||kind==='number'?'change':'input',()=>handler(kind==='checkbox'?n.checked:kind==='number'?Number(n.value):n.value,n));
    l.append(n);parent.append(l);return n;
  }
  render(){
    const pages=this.$('pages');pages.replaceChildren();
    this.pages.forEach((p,i)=>{const b=make('button',pageLabel(p,i),'item'+(i===this.pageIndex?' active':''));b.addEventListener('click',()=>{this.pageIndex=i;this.componentIndex=-1;this.render();});pages.append(b);});
    if(!this.pages.length)pages.append(make('p','No pages yet. Add a clock or graphic.','muted'));
    this.renderSettings();this.renderElements();this.buttons();this.draw();
  }
  renderSettings(){
    const el=this.$('pageSettings');el.replaceChildren();const p=this.page;if(!p)return;
    if(!graphic(p)&&!clock(p)){el.append(make('p','Advanced page preserved as-is. Use the integration options to edit its YAML.','muted'));return;}
    if(typeof p.enabled==='string'&&p.enabled.trim().startsWith('{{'))el.append(make('p','Existing enable template preserved.','muted'));
    else this.field(el,'Enabled',p.enabled===undefined||['true','yes','1','on'].includes(String(p.enabled).toLowerCase()),'checkbox',v=>{p.enabled=v;this.changed();});
    if(typeof p.duration==='string'&&p.duration.trim().startsWith('{{'))el.append(make('p','Existing duration template preserved.','muted'));
    else this.field(el,'Duration (seconds)',p.duration??this.entry?.scan_interval??15,'number',(v,n)=>{p.duration=Math.round(clamp(v,1,9999));n.value=p.duration;this.changed();},{min:1,max:9999,step:1});
    if(clock(p)){
      if(typeof p.id==='string'&&p.id.trim().startsWith('{{'))el.append(make('p','Existing clock template preserved.','muted'));
      else this.field(el,'Clock ID',p.id??182,'number',(v,n)=>{p.id=Math.round(clamp(v,0,999999999));n.value=p.id;this.changed();},{min:0,max:999999999,step:1});
    }
  }
  renderElements(){
    const el=this.$('elements');const props=this.$('properties');el.replaceChildren();props.replaceChildren();
    if(!graphic(this.page)||!Array.isArray(this.page.components)){el.append(make('p','Select a graphic page to edit elements.','muted'));return;}
    this.page.components.forEach((c,i)=>{const b=make('button',c.type==='text'?String(c.content).slice(0,40)||'Text':c.type||'Advanced','item'+(i===this.componentIndex?' active':''));b.addEventListener('click',()=>{this.componentIndex=i;this.renderElements();this.draw();});el.append(b);});
    const c=this.component;if(!c){props.append(make('p','Add or select an element.','muted'));return;}
    const actions=make('div',undefined,'row');const remove=make('button','Remove element');remove.onclick=()=>{this.page.components.splice(this.componentIndex,1);this.componentIndex=-1;this.changed();this.renderElements();};actions.append(remove);
    const move=(delta)=>{const a=this.page.components,i=this.componentIndex,n=i+delta;if(n<0||n>=a.length)return;[a[n],a[i]]=[a[i],a[n]];this.componentIndex=n;this.changed();this.renderElements();};
    const up=make('button','↑ Layer');up.onclick=()=>move(-1);up.disabled=this.componentIndex===0;
    const down=make('button','↓ Layer');down.onclick=()=>move(1);down.disabled=this.componentIndex===this.page.components.length-1;actions.append(up,down);props.append(actions);
    if(!editable(c)){props.append(make('p','Advanced or templated component preserved. Edit its full configuration in integration options.','muted'));return;}
    const xy=make('div',undefined,'cols');props.append(xy);
    for(let i=0;i<2;i++)this.field(xy,i===0?'X':'Y',c.position[i],'number',(v,n)=>{c.position[i]=Math.round(clamp(v,0,c.type==='rectangle'?64-c.size[i]:63));n.value=c.position[i];this.changed();},{min:0,max:63,step:1}).dataset.axis=i;
    this.field(props,'Colour',hex(c.color),'color',v=>{c.color=fromHex(v);this.changed();});
    if(c.type==='text'){
      this.field(props,'Text or Home Assistant template',c.content,'textarea',v=>{c.content=v;this.changed();},{maxLength:1024});
      const fonts=['PICO_8','GICKO','FIVE_PIX','ELEVEN_PIX','CLOCK','PIX24'];if(c.font&&!fonts.includes(c.font))fonts.push(c.font);
      this.field(props,'Font',c.font||'PICO_8','select',v=>{c.font=v;this.changed();},{options:fonts});
      const entityRow=make('div',undefined,'row');const input=make('input');input.placeholder='Search entity ID';input.setAttribute('aria-label','Entity ID');input.setAttribute('list','pixoo-entities');const list=make('datalist');list.id='pixoo-entities';for(const id of Object.keys(this._hass?.states||{}).sort()){const op=make('option');op.value=id;list.append(op);}const insert=make('button','Insert entity');insert.onclick=()=>{const id=input.value.trim();if(!Object.hasOwn(this._hass?.states||{},id))return;const template="{{ states('"+id+"') }}";if(c.content.length+template.length>1024)return;c.content+=template;this.changed();this.renderElements();};entityRow.append(input,list,insert);props.append(entityRow);
    }else{
      const wh=make('div',undefined,'cols');props.append(wh);
      for(let i=0;i<2;i++)this.field(wh,i===0?'Width':'Height',c.size[i],'number',(v,n)=>{c.size[i]=Math.round(clamp(v,1,64-c.position[i]));n.value=c.size[i];this.changed();},{min:1,max:64,step:1});
      this.field(props,'Filled',c.filled!==false,'checkbox',v=>{c.filled=v;this.changed();});
    }
  }
  previewText(content){
    return String(content||'').replace(/\{\{\s*states\(['"]([\w.]+)['"]\)\s*\}\}/g,(_,id)=>this._hass?.states?.[id]?.state||'—').replace(/\{\{.*?\}\}/g,'[template]');
  }
  draw(){
    const c=this.$('canvas'),ctx=c.getContext('2d');ctx.fillStyle='#080b10';ctx.fillRect(0,0,64,64);ctx.textBaseline='top';
    const p=this.page;if(!p)return;
    if(clock(p)){ctx.fillStyle='#ffffff';ctx.font='bold 12px monospace';ctx.textAlign='center';ctx.fillText(new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}),32,23);ctx.fillStyle='#62c5ff';ctx.font='6px monospace';ctx.fillText('CLOCK '+String(p.id??''),32,42);ctx.textAlign='left';return;}
    if(!graphic(p)||!Array.isArray(p.components)){ctx.fillStyle='#9ba6b9';ctx.font='7px monospace';ctx.fillText('ADVANCED',5,28);return;}
    p.components.forEach((el,i)=>{
      if(!pair(el.position,0,63))return;
      const [x,y]=el.position;ctx.fillStyle=hex(el.color);ctx.strokeStyle=ctx.fillStyle;
      if(el.type==='rectangle'&&pair(el.size,1,64)){if(el.filled!==false)ctx.fillRect(x,y,...el.size);else ctx.strokeRect(x+.5,y+.5,el.size[0]-1,el.size[1]-1);}
      else if(el.type==='text'){ctx.font='6px monospace';ctx.textAlign='left';this.previewText(el.content).split('\n').forEach((line,n)=>ctx.fillText(line,x,y+n*7));}
      else{ctx.fillStyle='#7e8797';ctx.strokeRect(x+.5,y+.5,11,11);}
      if(i===this.componentIndex){const [w,h]=this.elementSize(el);ctx.strokeStyle='#40cfff';ctx.setLineDash([1,1]);ctx.strokeRect(x+.5,y+.5,Math.max(1,w-1),Math.max(1,h-1));ctx.setLineDash([]);}
    });
  }
  elementSize(c){if(c.type==='rectangle'&&pair(c.size,1,64))return c.size;return [Math.min(64,Math.max(4,...this.previewText(c.content).split('\n').map(l=>l.length*4))),Math.min(64,Math.max(7,this.previewText(c.content).split('\n').length*7))];}
  point(e){const r=this.$('canvas').getBoundingClientRect();return [Math.floor((e.clientX-r.left)*64/r.width),Math.floor((e.clientY-r.top)*64/r.height)];}
  pointerDown(e){
    if(!this.ready||!graphic(this.page)||!Array.isArray(this.page.components))return;
    const [x,y]=this.point(e);const a=this.page.components;
    let i=-1;for(let j=a.length-1;j>=0;j--){const c=a[j];if(!editable(c))continue;const [w,h]=this.elementSize(c);if(x>=c.position[0]&&x<c.position[0]+w&&y>=c.position[1]&&y<c.position[1]+h){i=j;break;}}
    if(i<0)return;this.componentIndex=i;this.drag={start:[x,y],origin:[...a[i].position]};this.$('canvas').setPointerCapture(e.pointerId);this.renderElements();this.draw();
  }
  pointerMove(e){if(!this.drag||!editable(this.component))return;const pt=this.point(e),c=this.component;
    c.position=pt.map((v,i)=>Math.round(clamp(this.drag.origin[i]+v-this.drag.start[i],0,c.type==='rectangle'?64-c.size[i]:63)));
    this.shadowRoot.querySelectorAll('[data-axis]').forEach(n=>n.value=c.position[Number(n.dataset.axis)]);this.changed();
  }
  endDrag(){this.drag=null;}
}
if(!customElements.get('pixoo-enhanced-editor'))customElements.define('pixoo-enhanced-editor',PixooEnhancedEditor);
