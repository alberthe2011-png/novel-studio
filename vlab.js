/* ============================================================
   小说工坊 · 变体实验室 vlab.js
   功能：④原子变体生成器（🧬） + ③原子强度分档/张力门
   ------------------------------------------------------------
   前置（见交付说明）：
   manifest.json → "js": ["index.js", "vlab.js"]
   style.css 末尾 → 「变体实验室CSS」块
   若控制台出现 [VLab] 警告 → 按提示在 variants.js / core.js 末尾加暴露行
   ============================================================ */
(function(){
'use strict';

/* ===== 与工程真实命名对齐（改错就挂不上钩，控制台会提示） ===== */
const RENDER_ATOMS='renderAtoms';   // 玩法库列表渲染函数名
const RENDER_VAR  ='renderVar';     // 变体页渲染函数名
const ACTS=['手交','口交','足交','乳交','指奸','后入','骑乘','腿交','肛交','道具','边缘控制','双穴同用'];
const IV={'轻':[1,4],'中':[3,7],'重':[5,10]};  // 档位→张力区间

/* ===== 全局状态兜底 ===== */
function st(){ return window.S||window.DB||window.STATE||null; }

/* ===== ③ 强度分档 ===== */
function autoLv(a){ if(a.intensity)return a.intensity; const t=a.tension||0; return t>=7?'重':(t>=4?'中':'轻'); }
function migrate(){
  const s=st(); if(!s||!Array.isArray(s.atoms))return;
  s.atoms.forEach(a=>{
    a.intensity=autoLv(a);
    if(a.tension==null)a.tension={'轻':3,'中':5,'重':7}[a.intensity];
    if(a.variantOf&&!a.series){const b=s.atoms.find(x=>x.id===a.variantOf);a.series=b?(b.series||b.id):a.variantOf;}
    if(!Array.isArray(a.tags))a.tags=[];
  });
}
function gate(atom,chapterT){
  const [lo,hi]=IV[autoLv(atom)]||[1,10]; const t=chapterT||5;
  return (t<lo||t>hi)?{ok:false,msg:'⚠张力不匹配：章'+t+' vs '+autoLv(atom)+'档('+lo+'~'+hi+')'}:{ok:true};
}
function pick(pool,curId){
  const s=st(),cur=s.atoms.find(a=>a.id===curId);
  if(cur&&cur.series){const fam=pool.filter(id=>{const a=s.atoms.find(x=>x.id===id);return a&&a.series===cur.series;});
    if(fam.length>1)return fam[Math.floor(Math.random()*fam.length)];}
  return pool[Math.floor(Math.random()*pool.length)]||null;
}
window.atomBadges=function(a){
  let h='<span class="vbadge">'+autoLv(a)+'</span>';
  if(a.variantOf)h+='<span class="vbadge">变体</span>';
  if(a.series)h+='<span class="vbadge">系列'+String(a.series).slice(-4)+'</span>';
  return h;
};
window.VLab={open,gate,pick,autoLv,migrate};

/* ===== ④ 变体生成器 UI ===== */
let baseId=null,sel=new Set();
function open(id){
  const s=st(); baseId=id; sel=new Set();
  const b=s&&s.atoms.find(a=>a.id===id); if(!b){alert('[VLab] 找不到原子 '+id+'（检查 window.S 暴露）');return;}
  showModal(formHTML(b)); wireForm(b);
}
function showModal(html){
  close();
  const m=document.createElement('div');
  m.innerHTML='<div class="vmask" onclick="VLab._close()"></div><div class="vmodal">'+html+'</div>';
  m.id='vl-root'; document.body.appendChild(m);
}
function close(){const e=document.getElementById('vl-root');if(e)e.remove();}
window.VLab._close=close;

function formHTML(b){
  const s=st(),chars=s.characters||s.chars||[];
  const auto=chars.filter(c=>(b.name||'').includes(c.name)||(b.tags||[]).some(t=>(t||'').includes(c.name)));
  const chips=ACTS.map(a=>'<span class="vchip" data-act="'+a+'">'+a+'</span>').join('');
  const cks=chars.map(c=>'<label style="display:inline-block;margin-right:10px"><input type="checkbox" class="v-char" data-n="'+c.name+'" '+(auto.some(x=>x.name===c.name)?'checked':'')+'> '+c.name+'</label>').join('')||'（无角色卡）';
  return '<h3>🧬 衍生变体 · '+(b.name||'未命名')+'（'+autoLv(b)+'档/张力'+(b.tension==null?'?':b.tension)+'）</h3>'
  +'<div class="vfield"><label>新核心动作（可多选）</label>'+chips+'<input type="text" id="v-custom" placeholder="自定义动作，逗号分隔"></div>'
  +'<div class="vfield"><label>强度档位</label><select id="v-lv"><option>轻</option><option selected>中</option><option>重</option></select></div>'
  +'<div class="vfield"><label>数量</label><select id="v-n"><option>1</option><option selected>2</option><option>3</option></select></div>'
  +'<div class="vfield"><label>台词口吻角色（默认自动匹配）</label>'+cks+'</div>'
  +'<div class="vfield"><label>场景约束（地点/道具，留空=沿用基底情境）</label><input type="text" id="v-scene" value="'+String(b.scene||'').replace(/"/g,'')+'"></div>'
  +'<div class="vfield"><label>自由引导备注</label><textarea id="v-note" rows="2" placeholder="例：更温柔一点 / 保留那句羞耻感"></textarea></div>'
  +'<button class="vbtn" id="v-go">✨ 生成变体</button><button class="vbtn gray" onclick="VLab._close()">取消</button>'
  +'<div id="v-msg" style="color:#f87171;margin-top:8px;white-space:pre-wrap"></div>';
}
function wireForm(b){
  const root=document.getElementById('vl-root');
  root.querySelectorAll('.vchip').forEach(ch=>ch.onclick=()=>{ch.classList.toggle('on');
    ch.classList.contains('on')?sel.add(ch.dataset.act):sel.delete(ch.dataset.act);});
  root.querySelector('#v-go').onclick=()=>gen(b);
}
async function gen(b){
  const s=st(),api=(s&&(s.api||s.cfg&&s.cfg.api))||{};
  const root=document.getElementById('vl-root'),msg=root.querySelector('#v-msg'),btn=root.querySelector('#v-go');
  if(!api.base||!api.key){msg.textContent='先在 🔌解析通道 填好API';return;}
  const custom=root.querySelector('#v-custom').value.trim();
  const acts=[...sel,...(custom?custom.split(/[,，、]\s*/):[])].filter(Boolean).join('、')||'口交';
  const lv=root.querySelector('#v-lv').value, n=+root.querySelector('#v-n').value;
  const chars=(s.characters||s.chars||[]).filter(c=>{const k=root.querySelector('.v-char[data-n="'+c.name+'"]');return k&&k.checked;});
  const scene=root.querySelector('#v-scene').value.trim(), note=root.querySelector('#v-note').value.trim();
  btn.disabled=true;btn.textContent='生成中…';msg.textContent='';
  let out='',err='';
  for(let i=0;i<2;i++){
    try{ out=await callAPI(buildPrompt(b,acts,lv,n,chars,scene,note),api);
      const arr=parseArr(out); return preview(b,arr); }
    catch(e){ err=e.message; }
  }
  btn.disabled=false;btn.textContent='✨ 生成变体';
  msg.textContent='生成失败：'+err+'\n——原始返回前300字——\n'+String(out).slice(0,300);
}
function buildPrompt(b,acts,lv,n,chars,scene,note){
  const cj=chars.map(c=>'- '+c.name+'：口吻='+(c.speech||'')+'；例句='+String(c.quote||'').slice(0,60)).join('\n')||'（无，台词写中性叙述）';
  return '你是情色小说的玩法原子设计师。基于【基底原子】设计'+n+'个变体原子。\n'
  +'核心新动作：'+acts+'；强度档位：'+lv+'（张力参考：轻≤3、中4-6、重≥7，据此重估tension数值）。\n\n'
  +'【不变量——违反任何一条即作废】\n'
  +'1. 等步映射：变体第N步的内心情绪状态必须与基底第N步一致，只换动作载体与台词措辞；最多插入1个"过渡步"做体位/位置转换，其情绪取前后两步中间态。steps总条数=基底±1。\n'
  +'2. 主动方/承受方身份与权力动态完全不变：谁引导、谁承受、如何翻转，逐条保持。\n'
  +'3. 台词口吻严格符合【角色风格】；无角色信息时用中性叙述。\n'
  +'4. 全部动作在【场景约束】内物理可行。\n'
  +'5. 结束状态的关系走向与基底一致（更亲密/更疏离/埋下张力，不改性质）。\n\n'
  +'【变量——必须全部重新设计】\n'
  +'a. 引入触发：从基底第1步情绪出发，设计自然滑入新动作的临界时刻（台词/眼神/位置变化），写进第1步。\n'
  +'b. 每步动作符合"'+acts+'"的真实身体逻辑（姿势/部位/节奏/生理反应），禁止套用基底动作描写。\n'
  +'c. 每个变体≥2个基底中不存在的具体感官细节（气味/触感/声音/温度），禁用基底已出现的感官词汇。\n'
  +'d. '+(n>1?'各变体节奏与视角必须差异化，不得雷同。':'细节要具体，禁模板句。')+'\n\n'
  +'【基底原子】\n'+JSON.stringify(b,null,1)+'\n\n'
  +'【角色风格】\n'+cj+'\n\n'
  +'【场景约束】\n'+(scene||'沿用基底原子情境，不新增地点道具')+'\n\n'
  +'【用户备注】\n'+(note||'无')+'\n\n'
  +'【输出】只输出JSON数组，无任何解释。每个对象与基底原子字段完全同构（六维度键名、steps结构照抄基底），另加："intensity":"'+lv+'"、"variantOf":"'+b.id+'"、tags=基底tags加"'+acts+'变体"。';
}
async function callAPI(prompt,api){
  const ctrl=new AbortController();const tm=setTimeout(()=>ctrl.abort(),90000);
  try{
    const r=await fetch(api.base.replace(/\/+$/,'')+'/chat/completions',{method:'POST',signal:ctrl.signal,
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+api.key},
      body:JSON.stringify({model:api.model,temperature:0.9,max_tokens:3200,thinking:{type:'disabled'},
        messages:[{role:'system',content:'你是资深情色小说玩法设计师，只输出严格JSON。'},{role:'user',content:prompt}]})});
    if(!r.ok)throw new Error('HTTP '+r.status+' '+(await r.text()).slice(0,200));
    const j=await r.json();return (j.choices&&j.choices[0]&&j.choices[0].message.content)||'';
  }finally{clearTimeout(tm);}
}
function parseArr(t){
  if(!t)throw new Error('空返回');
  const s=String(t).replace(/```json|```/g,'').trim();
  if(!s.includes('['))throw new Error('模型未返回JSON（疑似拒绝）');
  const i=s.indexOf('['),j=s.lastIndexOf(']');
  const arr=JSON.parse(s.slice(i,j+1));
  if(!Array.isArray(arr)||!arr.length)throw new Error('数组为空');
  return arr;
}
function preview(b,arr){
  const rows=arr.map((v,i)=>'<div class="vprev"><label><input type="checkbox" class="v-keep" data-i="'+i+'" checked> <b>'
    +String(v.name||'变体'+(i+1)).slice(0,30)+'</b> <span class="vbadge">'+(v.intensity||autoLv(v))+'</span> 张力'+(v.tension==null?'?':v.tension)+'</label>'
    +'<div style="color:#9ca3af;font-size:12px;margin-top:4px">'+String((v.steps&&v.steps[0]&&(v.steps[0].act||v.steps[0]))||'').slice(0,80)+'</div></div>').join('');
  showModal('<h3>✅ 变体预览（勾选后入库，挂到「'+(b.name||'')+'」系列下）</h3>'+rows
    +'<button class="vbtn" id="v-commit">入库所选</button><button class="vbtn gray" onclick="VLab._close()">放弃</button>');
  document.querySelector('#vl-root #v-commit').onclick=()=>{
    const s=st();let n=0;
    document.querySelectorAll('.v-keep').forEach(k=>{
      if(!k.checked)return;const v=arr[+k.dataset.i];
      if(!Array.isArray(v.steps)||!v.steps.length)return;
      v.id='v'+Date.now()+Math.random().toString(36).slice(2,6);
      v.variantOf=b.id; v.series=b.series||b.id; v.src='变体'; v.steps=v.steps.slice(0,9);
      v.intensity=autoLv(v); if(!Array.isArray(v.tags))v.tags=[];
      s.atoms.push(v);n++;
    });
    close();
    if(window[RENDER_ATOMS])window[RENDER_ATOMS]();
    alert('已入库 '+n+' 个变体');
  };
}

/* ===== 渲染挂钩 ===== */
function addBtns(){
  let added=0;
  document.querySelectorAll('[data-atom-id],[data-aid]').forEach(el=>{
    if(el.querySelector('.vlab-btn'))return;
    const id=el.getAttribute('data-atom-id')||el.getAttribute('data-aid');
    const bt=document.createElement('button');bt.className='vlab-btn';bt.textContent='🧬';
    bt.onclick=e=>{e.stopPropagation();open(id);};el.appendChild(bt);added++;
  });
  return added;
}
function markTension(){
  const s=st(); if(!s)return;
  document.querySelectorAll('[data-atom]').forEach(el=>{
    const at=(s.atoms||[]).find(x=>x.id===el.getAttribute('data-atom'));
    if(at&&el.dataset.t&&!gate(at,+el.dataset.t).ok){
      el.style.outline='1px dashed #f59e0b';el.title=gate(at,+el.dataset.t).msg;
    }
  });
}
function hook(){
  migrate();
  if(typeof window[RENDER_ATOMS]==='function'&&!window[RENDER_ATOMS].__vl){
    const o=window[RENDER_ATOMS];
    const w=function(...a){const r=o.apply(this,a);migrate();addBtns();return r;};
    w.__vl=1;window[RENDER_ATOMS]=w;
  }
  if(typeof window[RENDER_VAR]==='function'&&!window[RENDER_VAR].__vl){
    const o=window[RENDER_VAR];
    const w=function(...a){const r=o.apply(this,a);migrate();markTension();return r;};
    w.__vl=1;window[RENDER_VAR]=w;
  }
}
let tries=0;
hook();
window.addEventListener('load',hook);
const timer=setInterval(()=>{hook();tries++;
  if(tries===5&&!window[RENDER_ATOMS])console.warn('[VLab] window.renderAtoms 不存在 → 在 variants.js 末尾加：window.renderAtoms = 你的玩法库渲染函数名;');
  if(tries===5&&!window[RENDER_VAR])console.warn('[VLab] window.renderVar 不存在 → 在 variants.js 末尾加：window.renderVar = 你的变体页渲染函数名;');
  if(tries===5&&!st())console.warn('[VLab] 全局状态不可见 → 在 core.js 末尾加：window.S = 你的全局状态对象名;');
  if((window[RENDER_ATOMS]&&window[RENDER_VAR]&&st())||tries>30)clearInterval(timer);
},1000);
})();
