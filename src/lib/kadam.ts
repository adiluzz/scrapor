/** Normalize publisher domain from Admin (host only, no scheme/path). */
export function kadamDomainHost(raw?: string | null): string | null {
  const v = (raw || "").trim();
  if (!v) return null;
  try {
    if (v.includes("://")) return new URL(v).host || null;
  } catch {
    /* fall through */
  }
  return v.replace(/^\/\//, "").split("/")[0] || null;
}

export function kadamBlockId(raw?: string | null): string | null {
  const v = (raw || "").trim();
  return v || null;
}

/**
 * Isolated Kadam Display Ads embed (type `bn`).
 * Matches the current Kadam publisher tag: `k_init.push({id,type,domain})`
 * + shared loader `https://{domain}/qsr75a77.js`. Empty creatives call
 * `kdmFallback` / postMessage so the waterfall can advance.
 */
export function kadamSlotSrcDoc(
  blockId: string,
  domain: string,
  width: number,
  height: number
): string {
  const host = kadamDomainHost(domain);
  if (!host) return "";
  const id = JSON.stringify(blockId);
  const hostJson = JSON.stringify(host);
  const slotClass = JSON.stringify(blockId);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
html,body{margin:0;padding:0;overflow:hidden;background:transparent;width:${width}px;height:${height}px;}
div[class]{width:100%;height:100%;}
</style></head><body>
<div class=${slotClass}></div>
<script>
(function(){
  var id=${id};
  var host=${hostJson};
  window.kdmFallback=function(){
    try{parent.postMessage({source:'kadam-slot',empty:true,id:id},'*');}catch(e){}
  };
  window.k_init=window.k_init||[];
  k_init.push({id:id,type:'bn',domain:host,refresh:false,next:0});
  var s=document.createElement('script');
  s.async=true;
  s.charset='utf-8';
  s.setAttribute('data-cfasync','false');
  s.src='https://'+host+'/qsr75a77.js';
  s.onerror=function(){ window.kdmFallback('script_error'); };
  document.head.appendChild(s);
})();
</script>
</body></html>`;
}
