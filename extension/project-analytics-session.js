/* Sends a read-only report to a dedicated same-origin analytics page. */
((root)=>{
  'use strict';
  const valid=id=>/^[a-f0-9-]{36}$/i.test(id||'');
  const channelFor=id=>new root.BroadcastChannel('kicad-project-analytics:'+id);
  function open(prepare){
    if(!root.BroadcastChannel||!root.crypto?.randomUUID)throw Error('This viewer cannot open a project analytics session.');
    const id=root.crypto.randomUUID(),channel=channelFor(id),document=root.document;
    const url=root.chrome.runtime.getURL('project-analytics.html')+'#'+id;
    let panel=null,closed=false,report=null;
    function stop(){
      if(closed)return;
      closed=true;root.clearTimeout(expiration);channel.close();
    }
    const expiration=root.setTimeout(stop,180000);
    async function respond(message,send){
      if(message?.type==='received'){stop();return;}
      if(message?.type!=='ready'||closed)return;
      report??=Promise.resolve().then(prepare).then(value=>({type:'report',value}),error=>({type:'error',message:error.message}));
      const result=await report;
      if(!closed)send(result);
    }
    channel.onmessage=event=>respond(event.data,result=>channel.postMessage(result));
    try{
      if(root.KiCadVSCodeContext||root.KiCadAndroidRuntime||root.KiCadIOSRuntime){
        panel=document.createElement('dialog');
        panel.className='project-analytics-host';panel.setAttribute('aria-label','Project analytics');
        const frame=document.createElement('iframe'),frameURL=new URL(url,root.location.href);
        frameURL.searchParams.set('parentOrigin',root.location.origin);
        frame.src=frameURL.href;frame.title='Project analytics';
        panel.append(frame);document.body.append(panel);
        const route=event=>{
          if(event.source!==frame.contentWindow||event.origin!==frameURL.origin||event.data?.id!==id)return;
          if(event.data.type==='kicad-analytics:close'){panel.close();return;}
          void respond(event.data,result=>frame.contentWindow.postMessage({...result,id},frameURL.origin));
        };
        root.addEventListener('message',route);
        panel.addEventListener('close',()=>{root.removeEventListener('message',route);stop();panel.remove();},{once:true});
        panel.showModal();
      }else{
        const anchor=document.createElement('a');
        anchor.href=url;anchor.target='_blank';anchor.rel='noopener noreferrer';anchor.hidden=true;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
      }
    }catch(error){stop();panel?.remove();throw error;}
    return ()=>{stop();if(panel?.open)panel.close();};
  }
  function receive(id,{onReport,onError}){
    if(!valid(id)||!root.BroadcastChannel){onError('Open Analytics from a saved schematic or PCB.');return ()=>{};}
    const parentOrigin=new URLSearchParams(root.location.search).get('parentOrigin');
    const embedded=parentOrigin&&root.parent!==root;
    const channel=embedded?null:channelFor(id);
    const send=data=>embedded?root.parent.postMessage({...data,id},parentOrigin):channel.postMessage(data);
    function close(){root.clearTimeout(timeout);channel?.close();if(embedded)root.removeEventListener('message',read);}
    const timeout=root.setTimeout(()=>{close();onError('The drawing did not send a report. Reopen Analytics from the drawing.');},120000);
    function read(event){
      if(embedded&&(event.source!==root.parent||event.origin!==parentOrigin||event.data?.id!==id))return;
      if(event.data?.type==='report'){send({type:'received'});close();onReport(event.data.value);}
      else if(event.data?.type==='error'){close();onError(event.data.message);}
    }
    if(embedded)root.addEventListener('message',read);else channel.onmessage=read;
    send({type:'ready'});
    return close;
  }
  root.KiCadProjectAnalyticsSession={open,receive};
})(globalThis);
