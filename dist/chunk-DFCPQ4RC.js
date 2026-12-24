var r=e=>{let t=0;for(let n of String(e))t=(t*31+n.charCodeAt(0))%2999;return".".repeat(t+1)},o=e=>new TextEncoder().encode(`[InternetShortcut]\r
URL=https://drive.google.com/file/d/`+e.id+`/view\r
GsDrive=`+e.id+`\r
Name=`+String(e.name||"").replace(/[\r\n]+/g," ").slice(0,120)+`\r
Size=`+(e.size||0)+`\r
Pad=`+r(e.id)+`\r
`),i=/\.(mp4|mov|m4v|webm|mkv|3gp|3gpp|avi|wmv|mpe?g|mts|m2ts|ogv|flv)$/i,m=e=>/^video\//.test(e.mime||"")||(!e.mime||e.mime==="application/octet-stream")&&i.test(e.name||"");function c(e){let t=new File([o(e)],(String(e.name||"").replace(i,"").replace(/[\\/]+/g,"-").trim()||"Video")+".url");return t.drv={id:e.id,name:e.name,size:e.size||0},t}export{o as a,m as b,c};
