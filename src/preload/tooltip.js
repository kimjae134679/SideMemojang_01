const {ipcRenderer}=require('electron');
ipcRenderer.on('tooltip:text',(_event,text)=>{document.getElementById('label').textContent=text;});
