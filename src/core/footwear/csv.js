export function exportRows(name, rows) {
  const csv = rows.map(row=>row.map(v=>{
    const s=String(v??"");
    const safe=typeof v==="string" && /^\s*[+=@-]/.test(s) ? "'"+s : s;
    return '"'+safe.replaceAll('"','""')+'"';
  }).join(",")).join("\r\n");
  const a=document.createElement("a");
  a.download=name+".csv";
  a.href=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
