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
 * Uses the documented globals + `https://{domain}/{id}.js` tag pattern;
 * `kdmFallback` posts to the parent so the waterfall can advance.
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
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
html,body{margin:0;padding:0;overflow:hidden;background:transparent;width:${width}px;height:${height}px;}
</style></head><body>
<script>
(function(){
  var id=${id};
  var host=${hostJson};
  window.kdmDomain=host;
  window.kdmId=id;
  window.kdmType='bn';
  window.kdmFallback=function(){
    try{parent.postMessage({source:'kadam-slot',empty:true,id:id},'*');}catch(e){}
  };
  var s=document.createElement('script');
  s.async=true;
  s.src='https://'+host+'/'+id+'.js';
  s.onerror=function(){ window.kdmFallback('script_error'); };
  document.body.appendChild(s);
})();
</script>
</body></html>`;
}
