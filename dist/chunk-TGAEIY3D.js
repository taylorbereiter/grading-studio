function f(r,s,n){let t={},o=s.split(`
`);return Object.keys(r).sort().forEach((c,a)=>{if(!o[a])return;let[e,p=e]=o[a].replace(/¶/g,`
`).split("\xA6");t[c]=typeof r[c]=="object"?{one:e,other:p}:e}),n&&(t["@locale"]=n),t}export{f as a};
