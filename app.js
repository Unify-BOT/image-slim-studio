(function(){
"use strict";
const U=ImageSlim,$=id=>document.getElementById(id),files=[],toasts=new Set();let busy=false;
const fmt=n=>n<1024?n+" B":n<1024**2?(n/1024).toFixed(1)+" KiB":(n/1024**2).toFixed(2)+" MiB";
const pct=(a,b)=>((a-b)/a*100).toFixed(1)+"%";
function message(s,error=false){$("notice").textContent=s;$("notice").classList.toggle("error",error);}
function set(el,s){el.textContent=s;}
function element(tag,t,cls){const e=document.createElement(tag);if(t)e.textContent=t;if(cls)e.className=cls;return e;}
function release(item){if(item.url)URL.revokeObjectURL(item.url);item.url=null;item.output=null;}
function save(blob,name){const url=URL.createObjectURL(blob),a=element("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();toasts.add(url);setTimeout(()=>{URL.revokeObjectURL(url);toasts.delete(url);},60000);}
function button(name,fn,cls="secondary"){const b=element("button",name,cls);b.type="button";b.disabled=busy;b.addEventListener("click",fn);return b;}
function update(){
  const results=files.filter(x=>x.output),totalIn=results.reduce((a,x)=>a+x.file.size,0),totalOut=results.reduce((a,x)=>a+x.output.size,0);
  set($("count"),files.length+"枚");set($("total-label"),results.length?"比較対象（"+results.length+"枚）":"元画像の容量");set($("total-in"),results.length?fmt(totalIn):files.length?fmt(files.reduce((a,x)=>a+x.file.size,0)):"—");set($("total-out"),results.length?fmt(totalOut):"—");set($("saved"),results.length?pct(totalIn,totalOut):"—");$("saved").title=results.length?"変換済み"+results.length+"枚で比較":"";
  $("empty").hidden=files.length>0;$("items").replaceChildren();
  for(const item of files){
    const li=element("li",null,"item"),thumb=element("div",null,"thumb"),info=element("div"),actions=element("div",null,"item-actions");
    if(item.url){const im=element("img");im.src=item.url;im.alt="変換結果のプレビュー";thumb.append(im);}else thumb.append(element("span",item.header.format.toUpperCase()));
    info.append(element("div",item.file.name,"item-title"),element("div",item.header.width+" × "+item.header.height+" / 元 "+fmt(item.file.size),"detail"));
    if(item.output)info.append(element("div",item.width+" × "+item.height+" / "+fmt(item.output.size)+" / "+pct(item.file.size,item.output.size)+" 削減",item.output.size>item.file.size?"detail bad":"detail good"));
    info.append(element("div",item.error||item.state||"変換待ち",item.error?"detail bad":"detail"));
    if(item.state==="変換中")li.setAttribute("aria-busy","true");
    if(item.output)actions.append(button("保存",()=>save(item.output,item.name),"primary"));
    actions.append(button("削除",()=>{release(item);files.splice(files.indexOf(item),1);update();}));
    li.append(thumb,info,actions);$("items").append(li);
  }
  $("convert").disabled=busy||!files.length;$("download-all").disabled=busy||!results.length;$("clear").disabled=busy||!files.length;
  for(const id of ["choose","sample","input","format","quality","maxwidth","maxheight"])$(id).disabled=busy||id==="quality"&&$("format").value==="png";
}
function lock(v){busy=v;update();}
function syncQuality(){set($("quality-value"),$("format").value==="png"?"無劣化":$("quality").value+"%");set($("quality-help"),$("format").value==="png"?"PNGは画質設定を使いません。画素数によって容量が変わります。":"画質を下げるほど容量が小さくなる傾向があります。");update();}
async function add(list){
  if(busy)return;lock(true);const failures=[];let count=0,total=files.reduce((a,x)=>a+x.file.size,0);
  try{for(const file of Array.from(list)){
    if(files.length>=U.LIMITS.count){failures.push("最大24枚までです。");break;}
    if(file.size===0||file.size>U.LIMITS.fileBytes||total+file.size>U.LIMITS.totalBytes){failures.push(file.name+"：容量制限を超えています。");continue;}
    try{const h=U.header(await file.slice(0,1024*1024).arrayBuffer());
      files.push({file,header:h,output:null,url:null,state:"変換待ち"});total+=file.size;count++;
    }catch(e){failures.push(file.name+"："+e.message);}
  }}finally{lock(false);message(count+"枚を追加しました。"+(failures.length?" "+failures.slice(0,3).join(" / ")+(failures.length>3?" ほか"+(failures.length-3)+"件":""):""),!!failures.length);}
}
function blobOf(canvas,mime,quality){return new Promise((ok,fail)=>canvas.toBlob(b=>b&&b.type===mime?ok(b):fail(Error("このブラウザでは選択した形式に変換できません。")),mime,quality));}
async function decode(file){
  if(typeof createImageBitmap==="function"){
    const bitmap=await createImageBitmap(file,{imageOrientation:"from-image"});
    return {image:bitmap,width:bitmap.width,height:bitmap.height,close:()=>bitmap.close()};
  }
  const url=URL.createObjectURL(file),img=new Image();
  try{await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(Error("画像を読み込めません。"));img.src=url;});return {image:img,width:img.naturalWidth,height:img.naturalHeight,close:()=>{URL.revokeObjectURL(url);img.src="";}};}catch(e){URL.revokeObjectURL(url);throw e;}
}
async function convert(){
  if(busy||!files.length)return;
  const format=$("format").value,maxW=Number($("maxwidth").value),maxH=Number($("maxheight").value),q=Number($("quality").value)/100;
  if(!Object.hasOwn(U.MIME,format)||![maxW,maxH].every(n=>Number.isInteger(n)&&n>=1&&n<=U.LIMITS.dimension)||!Number.isFinite(q)||q<.1||q>1){message("最大サイズは1〜8192の整数で指定してください。",true);return;}
  lock(true);const names=new Set();let success=0,total=0;
  for(const item of files){release(item);item.error=null;item.state="変換待ち";}
  try{
    for(const item of files){
      item.state="変換中";update();await new Promise(requestAnimationFrame);let source=null,canvas=null;
      try{
        source=await decode(item.file);
        if(!source.width||!source.height||source.width>U.LIMITS.dimension||source.height>U.LIMITS.dimension||source.width*source.height>U.LIMITS.pixels)throw Error("展開後の画像が大きすぎます。");
        const size=U.resize(source.width,source.height,maxW,maxH);
        canvas=document.createElement("canvas");canvas.width=size.width;canvas.height=size.height;const ctx=canvas.getContext("2d",{alpha:format!=="jpg"});
        if(!ctx)throw Error("画像処理を開始できません。"); if(format==="jpg"){ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);}
        ctx.imageSmoothingQuality="high";ctx.drawImage(source.image,0,0,canvas.width,canvas.height);
        const blob=await blobOf(canvas,U.MIME[format],q);
        if(blob.size+total>U.LIMITS.outputBytes)throw Error("変換結果の合計容量上限を超えました。");
        item.output=blob;item.width=size.width;item.height=size.height;item.name=U.resultName(item.file.name,format,names);item.url=URL.createObjectURL(blob);total+=blob.size;item.state=blob.size>item.file.size?"完了（元より容量が増えました）":"変換完了";success++;
      }catch(e){item.error=e.message||"画像を変換できません。";item.state="変換失敗";}
      finally{if(source)source.close();if(canvas){canvas.width=1;canvas.height=1;}update();}
    }
    message(success+"/"+files.length+"枚の変換が完了しました。",success!==files.length);
  }finally{lock(false);}
}
$("choose").addEventListener("click",()=>$("input").click());
$("input").addEventListener("change",async e=>{const a=Array.from(e.target.files);e.target.value="";await add(a);});
const zone=$("drop");
window.addEventListener("dragover",e=>{if(Array.from(e.dataTransfer.types).includes("Files"))e.preventDefault();});
window.addEventListener("drop",e=>{if(Array.from(e.dataTransfer.types).includes("Files"))e.preventDefault();});
for(const event of ["dragenter","dragover"])zone.addEventListener(event,e=>{e.preventDefault();if(!busy)zone.classList.add("drag");});
zone.addEventListener("dragleave",e=>{if(!zone.contains(e.relatedTarget))zone.classList.remove("drag");});
zone.addEventListener("drop",e=>{e.preventDefault();zone.classList.remove("drag");if(!busy)add(e.dataTransfer.files);});
$("sample").addEventListener("click",async ()=>{
  if(busy)return;lock(true);
  try{const c=document.createElement("canvas");c.width=1600;c.height=1000;const ctx=c.getContext("2d");const g=ctx.createLinearGradient(0,0,1600,1000);g.addColorStop(0,"#a0d3bb");g.addColorStop(1,"#2e584a");ctx.fillStyle=g;ctx.fillRect(0,0,1600,1000);ctx.fillStyle="#e7e5ce";ctx.beginPath();ctx.arc(1160,250,110,0,Math.PI*2);ctx.fill();ctx.fillStyle="#12503c";ctx.beginPath();ctx.moveTo(0,1000);ctx.lineTo(600,350);ctx.lineTo(1040,780);ctx.lineTo(1460,500);ctx.lineTo(1600,1000);ctx.fill();ctx.fillStyle="#fff";ctx.font="bold 56px sans-serif";ctx.fillText("架空サンプル",80,100);let blob=await blobOf(c,"image/png",1);c.width=1;c.height=1;lock(false);await add([new File([blob],"架空サンプル.png",{type:"image/png"})]);}catch(e){message("架空サンプルを生成できません。",true);}finally{if(busy)lock(false);}
});
$("format").addEventListener("change",syncQuality);$("quality").addEventListener("input",syncQuality);$("convert").addEventListener("click",convert);
$("clear").addEventListener("click",()=>{files.forEach(release);files.length=0;update();message("画像一覧から削除しました。端末の元画像には影響しません。");});
$("download-all").addEventListener("click",async()=>{if(busy)return;const selected=files.filter(x=>x.output);if(!selected.length)return;lock(true);try{save(await U.zip(selected.map(x=>({name:x.name,blob:x.output}))),"画像軽量化.zip");message(selected.length+"枚をZIPにまとめました。");}catch(e){message(e.message||"一括保存に失敗しました。",true);}finally{lock(false);}});
window.addEventListener("pagehide",()=>{files.forEach(x=>{if(x.url)URL.revokeObjectURL(x.url);});for(const u of toasts)URL.revokeObjectURL(u);toasts.clear();});
window.addEventListener("pageshow",e=>{if(e.persisted){files.forEach(release);for(const item of files)item.state="再変換してください";update();}});
syncQuality();
})();
