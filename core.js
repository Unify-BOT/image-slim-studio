/* Pure image-header and ZIP helpers. No network, no dependencies. */
(function (g) {
  "use strict";
  const LIMITS = Object.freeze({ count: 24, fileBytes: 30*1024*1024, totalBytes: 150*1024*1024, pixels: 24e6, dimension: 8192, outputBytes: 150*1024*1024 });
  const MIME = Object.freeze({jpg:"image/jpeg",png:"image/png",webp:"image/webp"});
  function header(input) {
    const b=input instanceof Uint8Array?input:new Uint8Array(input), v=new DataView(b.buffer,b.byteOffset,b.byteLength);
    const text=(p,n)=>String.fromCharCode(...b.subarray(p,p+n));
    const need=(p,n)=>{if(p+n>b.length)throw Error("画像のヘッダーが不完全です。");};
    let width,height,format,animated=false;
    if(b.length>=24 && [137,80,78,71,13,10,26,10].every((x,i)=>x===b[i])&&text(12,4)==="IHDR"){
      format="png";width=v.getUint32(16);height=v.getUint32(20);
      for(let p=8;p+12<=b.length;){const len=v.getUint32(p),kind=text(p+4,4);if(kind==="acTL")animated=true;if(kind==="IDAT"||kind==="IEND")break;if(len>b.length-p-12)break;p+=len+12;}
    } else if(b.length>=12&&text(0,4)==="RIFF"&&text(8,4)==="WEBP"){
      format="webp";need(12,8);const chunk=text(12,4);
      if(chunk==="VP8X"){need(20,10);animated=Boolean(b[20]&2);width=1+b[24]+(b[25]<<8)+(b[26]<<16);height=1+b[27]+(b[28]<<8)+(b[29]<<16);}
      else if(chunk==="VP8L"){need(20,5);if(b[20]!==47)throw Error("WebPのヘッダーが不正です。");let bits=v.getUint32(21,true);width=(bits&0x3fff)+1;height=((bits>>>14)&0x3fff)+1;}
      else if(chunk==="VP8 "){need(20,10);if(b[23]!==0x9d||b[24]!==1||b[25]!==0x2a)throw Error("WebPのヘッダーが不正です。");width=v.getUint16(26,true)&0x3fff;height=v.getUint16(28,true)&0x3fff;}
    } else if(b.length>=4&&b[0]===255&&b[1]===216){
      format="jpg";let p=2;const sof=new Set([192,193,194,195,197,198,199,201,202,203,205,206,207]);
      while(p<b.length){if(b[p++]!==255)break;while(p<b.length&&b[p]===255)p++;if(p>=b.length)break;let marker=b[p++];if(marker===217||marker===218)break;if(marker===1||marker>=208&&marker<=215)continue;need(p,2);let len=v.getUint16(p);if(len<2)throw Error("JPEGのヘッダーが不正です。");if(sof.has(marker)){need(p,7);if(len<7)throw Error("JPEGのヘッダーが不正です。");height=v.getUint16(p+3);width=v.getUint16(p+5);break;}need(p,len);p+=len;}
    }
    if(!format||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw Error("JPEG・PNG・WebPの有効な画像を選んでください。");
    if(animated)throw Error("アニメーション画像には対応していません。");
    if(width>LIMITS.dimension||height>LIMITS.dimension||width*height>LIMITS.pixels)throw Error("画像の大きさが上限を超えています。");
    return {format,width,height};
  }
  function resize(w,h,maxW,maxH){if(![w,h,maxW,maxH].every(n=>Number.isFinite(n)&&n>0))throw Error("サイズが不正です。");const ratio=Math.min(1,maxW/w,maxH/h);return {width:Math.max(1,Math.floor(w*ratio)),height:Math.max(1,Math.floor(h*ratio))};}
  function resultName(name,format,used=new Set()){
    if(!Object.hasOwn(MIME,format))throw Error("出力形式が不正です。");
    let stem=name.replace(/\.[^.]+$/,"").replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_").replace(/[. ]+$/g,"").slice(0,120)||"画像";
    if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem))stem="_"+stem;
    let result=stem+"."+format;for(let i=2;used.has(result.toLowerCase());i++)result=stem+"-"+i+"."+format;
    used.add(result.toLowerCase());return result;
  }
  const table=new Uint32Array(256);
  for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[i]=c>>>0;}
  function crc32(bytes){let c=0xffffffff;for(const x of bytes)c=table[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
  function zipHeader(size){const b=new Uint8Array(size);return [b,new DataView(b.buffer)];}
  async function zip(files){
    if(!files.length||files.length>LIMITS.count)throw Error("保存する画像の件数が不正です。");
    if(files.reduce((n,f)=>n+f.blob.size,0)>LIMITS.outputBytes)throw Error("一括保存の容量上限を超えています。");
    const enc=new TextEncoder(),parts=[],central=[];let offset=0,centralBytes=0;
    for(const f of files){
      if(!f.name||/[\\/\u0000-\u001f]/.test(f.name)||f.name==="."||f.name==="..")throw Error("ファイル名が不正です。");
      const n=enc.encode(f.name),data=new Uint8Array(await f.blob.arrayBuffer()),crc=crc32(data),[local,l]=zipHeader(30);
      l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,data.length,true);l.setUint32(22,data.length,true);l.setUint16(26,n.length,true);
      const [dir,d]=zipHeader(46);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,n.length,true);d.setUint32(42,offset,true);
      parts.push(local,n,data);central.push(dir,n);offset+=local.length+n.length+data.length;centralBytes+=dir.length+n.length;
    }
    const [end,e]=zipHeader(22);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralBytes,true);e.setUint32(16,offset,true);
    return new Blob([...parts,...central,end],{type:"application/zip"});
  }
  const api={LIMITS,MIME,header,resize,resultName,crc32,zip};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else g.ImageSlim=api;
})(typeof globalThis!=="undefined"?globalThis:this);
