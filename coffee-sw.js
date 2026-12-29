self.addEventListener('push',event=>{
    let data={};
    try{data=event.data.json();}catch{}
    const body=data.test?'本機已收到測試提醒。':[
        data.tomorrow?'明天養豆期滿 '+Number(data.tomorrow)+' 鍋':'',
        data.due?'待杯測 '+Number(data.due)+' 鍋':''
    ].filter(Boolean).join('，')||'開啟後台查看烘焙日程';
    event.waitUntil(self.registration.showNotification('金成淬・烘焙日程',{
        body,icon:'/coffee-192.png',tag:data.test?'coffee-test':'coffee-day',data:{tab:data.test?'':data.due?'due':'rest'}
    }));
});
self.addEventListener('notificationclick',event=>{
    event.notification.close();
    const tab=event.notification.data?.tab;
    event.waitUntil(self.clients.openWindow('/roast_db.html'+(['due','rest'].includes(tab)?'#'+tab:'')));
});
