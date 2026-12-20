fetch("/api/android").then(r=>r.json()).then(release=>{
  if(!release.available)return;
  const info=document.createElement("p");
  info.textContent=release.version+" · "+(release.size/1048576).toFixed(1)+" MB · "+release.date+" · SHA-256 "+release.hash;
  const notes=document.createElement("p");
  notes.textContent=release.notes;
  const link=document.createElement("a");
  link.href="/download/android";link.textContent="Download APK";link.className="button button-primary";
  document.querySelector("#release").replaceChildren(link,info,notes);
}).catch(()=>{});
