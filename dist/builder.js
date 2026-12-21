import {base,embedTextFont,load,output} from './pdf.js?v=forms-1';

const {PDFName,PDFHexString,degrees,rgb}=window.PDFLib;
const clamp=(n,max=1)=>Math.max(0,Math.min(n,max));

async function exportForm(file,fields) {
  if(!fields.length)return {name:base(file)+'-form.pdf',blob:file};
  const pdf=await load(file);
  const key=PDFName.of;
  // getForm() would strip XFA data.
  if(pdf.catalog.lookupMaybe(key('AcroForm'),window.PDFLib.PDFDict)?.has(key('XFA')))
    throw Error('Этот документ содержит форму XFA. Добавление полей может повредить её.');
  const form=pdf.getForm();
  const used=new Set(form.getFields().map(f=>f.getName().split('.')[0]));
  const font=await embedTextFont(pdf,false);
  // Keep the complete font accessible to readers for future input, even on empty fields.
  function ensureDict(parent,name) {
    const dict=parent.lookup(key(name));
    if(dict)return dict;
    const created=pdf.context.obj({});
    parent.set(key(name),created);
    return created;
  }
  const fonts=ensureDict(ensureDict(form.acroForm.dict,'DR'),'Font');
  let alias='StudioSans';
  while(fonts.has(key(alias)))alias+='X';
  fonts.set(key(alias),font.ref);
  for(const f of fields) {
    const label=f.name.trim()||f.placeholder;
    const root=label.replaceAll('.','·');
    let name=root;
    for(let i=2;used.has(name);i++)name=root+' ('+i+')';
    used.add(name);
    const field=form.createTextField(name);
    field.acroField.dict.set(key('TU'),PDFHexString.fromText(label));
    if(f.multi)field.enableMultiline();
    if(f.value)field.setText(f.value);
    // pdf-lib rotates the widget around its displayed lower left corner.
    const v=f.unit;
    const point=(x,y)=>v.convertToPdfPoint(x*v.width,y*v.height);
    const [x,y]=point(f.x,f.y+f.h);
    const distance=([a,b])=>Math.hypot(a-x,b-y);
    const width=distance(point(f.x+f.w,f.y+f.h)),height=distance(point(f.x,f.y));
    const size=Math.max(1,Math.min(12,Math.floor(height*.6)));
    const appearance='/'+alias+' '+size+' Tf 0 g';
    field.acroField.setDefaultAppearance(appearance);
    field.addToPage(pdf.getPage(f.index),{
      x,y,width,height,rotate:degrees(v.rotation),font,
      borderWidth:0,backgroundColor:undefined,textColor:rgb(0,0,0)
    });
    // addToPage writes the appearance stream's local font name into DA.
    field.acroField.setDefaultAppearance(appearance);
  }
  return output(base(file)+'-form.pdf',await pdf.save({updateFieldAppearances:false}));
}

export function createBuilder(file,controls,wrap,openSettings) {
  const fields=[];
  let index,unit,selected,gesture,serial=0;
  wrap.classList.add('form-page');
  wrap.style.width='100%';
  const layer=document.createElement('div');
  layer.className='form-layer';
  const bar=document.createElement('div');
  bar.className='form-bar';
  bar.innerHTML='<span>Обведите область или нажмите на страницу</span><button type="button" class="secondary">Настроить поле</button><button type="button" class="secondary">Удалить</button>';
  controls.append(bar);
  const [edit,remove]=bar.querySelectorAll('button');
  const properties=document.createElement('div');
  properties.className='fields form-properties';
  properties.innerHTML=`
    <p class="hint">Выберите поле на странице или нажмите на свободное место, чтобы добавить новое.</p>
    <label>Имя поля<input type="text" autocomplete="off" maxlength="120"></label>
    <label>Тип ввода<select><option>Одна строка</option><option>Несколько строк</option></select></label>
    <label>Начальное значение<textarea rows="3" placeholder="Можно оставить пустым"></textarea></label>
    <p class="hint">Потяните за угол, чтобы изменить размер. Стрелки перемещают поле, Shift со стрелками меняет размер.</p>`;
  const name=properties.querySelector('input'),mode=properties.querySelector('select'),value=properties.querySelector('textarea');
  const caption=f=>f.name.trim()||f.placeholder;
  function changed() {
    wrap.dispatchEvent(new Event('formchange',{bubbles:true}));
  }
  function display(f) {
    const el=f.el;
    Object.assign(el.style,{left:f.x*100+'%',top:f.y*100+'%',width:f.w*100+'%',height:f.h*100+'%'});
    el.firstChild.textContent=f.value||caption(f);
    el.setAttribute('aria-label',caption(f));
    el.setAttribute('aria-pressed',String(f===selected));
  }
  function select(f) {
    const old=selected;
    selected=f;
    if(old)display(old);
    bar.firstChild.hidden=!!f;
    edit.hidden=remove.hidden=!f;
    for(const child of properties.children)child.hidden=child===properties.firstElementChild?!!f:!f;
    if(!f)return;
    display(f);
    name.value=f.name;
    name.placeholder=f.placeholder;
    mode.selectedIndex=Number(f.multi);
    value.value=f.value;
  }
  name.oninput=()=>{changed();selected.name=name.value;display(selected);};
  value.oninput=()=>{
    if(!selected.multi)value.value=value.value.replace(/\n/g,' ');
    changed();
    selected.value=value.value;
    display(selected);
  };
  mode.onchange=()=>{selected.multi=!!mode.selectedIndex;value.oninput();};
  edit.onclick=()=>{openSettings();name.focus();name.select();};
  remove.onclick=()=>{
    changed();
    fields.splice(fields.indexOf(selected),1);
    selected.el.remove();
    select(null);
  };
  function adjust(f,start,dx,dy,resize) {
    changed();
    if(resize) {
      f.w=Math.max(Math.min(.05,1-f.x),clamp(start.w+dx,1-f.x));
      f.h=Math.max(Math.min(.02,1-f.y),clamp(start.h+dy,1-f.y));
    } else {
      f.x=clamp(start.x+dx,1-f.w);
      f.y=clamp(start.y+dy,1-f.h);
    }
    display(f);
  }
  function add(x,y) {
    changed();
    const el=document.createElement('button');
    el.type='button';
    el.className='form-box';
    el.innerHTML='<span></span><i title="Изменить размер"></i>';
    const placeholder='Поле '+(++serial);
    const w=Math.min(.65,180/unit.width),h=Math.min(.3,28/unit.height);
    const f={index,unit,el,placeholder,name:placeholder,value:'',multi:false,x:clamp(x,1-w),y:clamp(y,1-h),w,h};
    el.onkeydown=e=>{
      if(e.key==='Delete'){select(f);remove.click();return;}
      if(!e.key.startsWith('Arrow'))return;
      e.preventDefault();
      select(f);
      adjust(f,f,((e.key==='ArrowRight')-(e.key==='ArrowLeft'))/unit.width,
        ((e.key==='ArrowDown')-(e.key==='ArrowUp'))/unit.height,e.shiftKey);
    };
    el.onclick=e=>{if(e.detail===0){select(f);edit.click();}};
    layer.append(el);
    fields.push(f);
    select(f);
    return f;
  }
  function position(e) {
    const r=layer.getBoundingClientRect();
    return {x:clamp((e.clientX-r.left)/r.width),y:clamp((e.clientY-r.top)/r.height)};
  }
  layer.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||gesture)return;
    const f=fields.find(item=>item.el.contains(e.target));
    if(f)select(f);
    layer.setPointerCapture(e.pointerId);
    gesture={id:e.pointerId,...position(e),f,start:f&&{...f},resize:e.target.tagName==='I'};
  };
  function move(e) {
    const g=gesture;
    if(!g||g.id!==e.pointerId)return;
    const {x,y}=position(e),dx=x-g.x,dy=y-g.y;
    if(g.f&&dx===0&&dy===0&&e.type==='pointerup')return;
    if(g.f)adjust(g.f,g.start,dx,dy,g.resize);
    else if(Math.abs(dx)>.04&&Math.abs(dy)>.015) {
      const f=g.draft??=add(g.x,g.y);
      Object.assign(f,{x:Math.min(x,g.x),y:Math.min(y,g.y),w:Math.abs(dx),h:Math.abs(dy)});
      display(f);
    }
  }
  layer.onpointermove=move;
  layer.onpointerup=e=>{
    if(gesture?.id!==e.pointerId)return;
    move(e);
    if(!gesture.f&&!gesture.draft)add(gesture.x,gesture.y);
    gesture=null;
  };
  layer.onpointercancel=()=>{
    if(gesture?.draft)remove.click();
    if(gesture?.f){Object.assign(gesture.f,gesture.start);display(gesture.f);}
    gesture=null;
  };
  select(null);
  return {
    properties,
    mount(page,viewport) {
      index=page;unit=viewport;gesture=null;
      layer.replaceChildren(...fields.filter(f=>f.index===index).map(f=>f.el));
      wrap.append(layer);
      select(null);
    },
    save:()=>exportForm(file,fields)
  };
}
