export function validateTaskFiles(files) {
  if (!Array.isArray(files) || files.length > 3 || files.reduce((n,f)=>n+f.size,0)>2*1024*1024) throw Error('До 3 файлов: PDF, JPEG, PNG. Не более 2 MB суммарно.');
  for(const f of files) {
    if (!f || !['application/pdf','image/jpeg','image/png'].includes(f.mime) || typeof f.name!=='string' || !f.name.trim() || f.name.length>180 || !Number.isInteger(f.size) || f.size<4 || typeof f.data!=='string' || !f.data.startsWith(`data:${f.mime};base64,`) || !/^[A-Za-z0-9+/]*={0,2}$/.test(f.data.split(',')[1]) || f.data.length>2800000) throw Error('Недопустимый файл');
  }
  return files.map(f=>({...f}));
}
