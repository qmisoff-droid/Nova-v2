// Renderer-only preferences. No command text is ever passed to the OS.
const deskLayouts = {
 default:[0,1,2,3,4], gaming:[2,3,1,4], silent:[2,3,4],
 work:[4,2,1,3], focus:[2,3], diagnostics:[2,4,3,1]
};
let miniMode=false, draggedWidget=null;
function deskSave(){
 try { localStorage.setItem("nova",JSON.stringify(pref)); } catch {toast(t("Не удалось сохранить","Could not save preferences"));}
}
function widgetNames(){return [t("Мастер","Setup"),t("Действия","Actions"),t("Показатели","Metrics"),t("График","Chart"),t("Система","System")];}
function currentDesk(){
 const id=Object.hasOwn(deskLayouts,pref.desk)?pref.desk:"default";
 return pref.layouts?.[id] || {order:[...deskLayouts[id]],wide:[]};
}
function arrangeWidgets(){
 const d=miniMode?{order:[2],wide:[]}:currentDesk();
 const root=$(".dashboard");
 const custom=d.order.join()!=="0,1,2,3,4"||d.wide.length;
 root.classList.toggle("custom",!!custom);
 root.classList.toggle("mini",miniMode);
 document.body.classList.toggle("floating",miniMode);
 [...root.children].forEach((el,i)=>{
   el.dataset.widget=i;
   el.hidden=!d.order.includes(i);
   el.style.order=d.order.indexOf(i);
   el.classList.toggle("wide",d.wide.includes(i));
 });
 if(pref.desk==="silent") metric="cpu";
 if(pref.desk==="gaming") metric="gpu";
 if(pref.desk==="work") metric="ram";
 $("#tabs").innerHTML=tabs();
}
function widgetMenu(){
 const d=currentDesk(), id=pref.desk||"default";
 const choices=[t("Стандарт","Default"),t("Игры","Gaming"),t("Тишина","Silent"),t("Работа","Work"),t("Минимум","Minimal"),t("Диагностика","Diagnostics")];
 modal(t("Рабочее пространство","Workspace"),'<div class="actions">'+Object.keys(deskLayouts).map((k,i)=>btn("desk:layout:"+k,choices[i],"",id===k?"selected":"")).join("")+'</div><p>'+t("Перетащите строки или используйте стрелки. Каждый макет сохраняется отдельно.","Drag rows or use arrows. Each layout is saved separately.")+'</p>'+
 [...d.order,...widgetNames().map((_,i)=>i).filter(i=>!d.order.includes(i))].map(i=>{
 const show=d.order.includes(i);
 return '<div class="item widgetRow" draggable="true" data-id="'+i+'"><b>'+widgetNames()[i]+'</b><div class="actions">'+
 (show?ib("desk:up:"+i,"ChevronLeft",t("Раньше","Earlier"))+ib("desk:down:"+i,"ChevronRight",t("Позже","Later"))+(i===2?"":ib("desk:wide:"+i,"PanelLeft",t("На всю ширину","Full width"),d.wide.includes(i)?"selected":"")):"")+
 ib("desk:toggle:"+i,show?"Eye":"EyeOff",show?t("Скрыть","Hide"):t("Показать","Show"))+'</div></div>';
 }).join("")+'<div class="actions">'+btn("desk:reset",t("Сбросить макет","Reset layout"),"RotateCcw")+
 (state.windows?btn("desk:mini",t("Поверх окон","Floating monitor"),"AppWindow"):"")+'</div>');
}
document.addEventListener("dragstart",e=>{draggedWidget=e.target.closest(".widgetRow")?.dataset.id; if(draggedWidget)e.dataTransfer.setData("text/plain",draggedWidget);});
document.addEventListener("dragover",e=>{if(e.target.closest(".widgetRow"))e.preventDefault();});
document.addEventListener("drop",e=>{
 const target=e.target.closest(".widgetRow");if(!target||draggedWidget==null)return;
 e.preventDefault();deskAction("drop:"+draggedWidget+":"+target.dataset.id);draggedWidget=null;
});
async function deskAction(key){
 const [op,n,m]=key.split(":"), i=Number(n);
 if(op==="mini"){
   const response=await window.nova.request("window","mini");
   if(response.error)return toast(na());
   miniMode=response.data; $("dialog").close(); page="home";render();return;
 }
 if(op==="cmd"){ $("dialog").close(); return $('aside [data-action="go:'+n+'"]')?.click(); }
 if(op==="vote"){
   pref.votes??={};
   pref.votes[n]=Math.max(-5,Math.min(5,(pref.votes[n]||0)+Number(m)));
   deskSave();render();return;
 }
 if(op==="forget"){delete pref.votes;deskSave();render();return;}
 if(op==="layout")pref.desk=n;
 pref.desk??="default"; pref.layouts??={};
 const d=currentDesk(), a=d.order, pos=a.indexOf(i);
 if(op==="toggle"){
   if(pos<0)a.push(i);else if(a.length>1)a.splice(pos,1);else return toast(t("Оставьте один виджет","Keep one widget"));
 }
 if(op==="wide")d.wide=d.wide.includes(i)?d.wide.filter(v=>v!==i):[...d.wide,i];
 if(op==="drop"&&a.includes(Number(m))&&pos>=0){const j=a.indexOf(Number(m));a.splice(pos,1);a.splice(j,0,i);}
 if(["up","down"].includes(op)&&pos>=0){a.splice(pos,1);a.splice(Math.max(0,pos+(op==="up"?-1:1)),0,i);}
 if(op==="reset")delete pref.layouts[pref.desk];else pref.layouts[pref.desk]=d;
 deskSave(); render();widgetMenu();
}
function commandMenu(){
 const hints={frames:"fps фпс кадры фризы игра играют cs2 тест proof stutter benchmark",insights:"blackbox чёрный ящик нагрев температура сбой почему тормозит компьютер память ram монитор сон",recovery:"undo откат вернуть последние изменения восстановить privacy отчёт",power:"батарея шум питание battery",store:"установка приложений установить программы winGet",diagnostics:"проверка ошибки диск smart",driverCenter:"драйвер инф driver",tweaks:"параметры твики настройка windows"};
 modal(t("Поиск по NOVA","Find in NOVA"),'<input id="cmdInput" class="search" aria-label="Search" autocomplete="off" placeholder="'+t("Например, FPS или откат","Try FPS or undo")+'"><div id="cmdResults"></div>');
 const input=$("#cmdInput"),results=$("#cmdResults");
 function update(){
 const q=input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
 const commands=Object.entries(pages()).map(([k,[ico,label]])=>[k,ico,label,hints[k]||""]);
 for(const [id,name] of state.catalog||[])commands.push(["store","Blocks",name,"установить install "+id]);
 results.innerHTML=commands.filter(([k,_,label,s])=>q.every(word=>(k+" "+label+" "+s).toLowerCase().includes(word))).slice(0,14).map(([k,ico,label],i)=>'<button class="quick" data-index="'+i+'" data-action="desk:cmd:'+k+'">'+icon(ico)+esc(label)+icon("ArrowUpRight")+'</button>').join("")||'<p>'+t("Совпадений нет","No matches")+'</p>';
 }
 input.oninput=update;update();input.focus();
 results.addEventListener("click",e=>{const b=e.target.closest("button");if(b?.dataset.action.endsWith(":store")){const name=b.textContent.trim();search=name===pages().store[1]?"":name;category="all";}});
 $("dialog").onkeydown=e=>{
 if(!$("#cmdInput"))return;
 const list=[...results.querySelectorAll("button")], j=list.indexOf(document.activeElement);
 if(e.key==="Enter"&&j<0){e.preventDefault();list[0]?.click();}
 if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();(list[j+(e.key==="ArrowDown"?1:-1)]||input).focus();}
 };
}
document.addEventListener("keydown",e=>{
 if(!e.ctrlKey||e.repeat||$("dialog").open)return;
 if(e.code==="KeyK"&&!miniMode){e.preventDefault();commandMenu();}
 if(e.code==="KeyB"&&e.shiftKey&&state.windows){e.preventDefault();insightsAction("mark");}
});
function advisorView(){
 const options=[], latest=state.latest, inv=state.inventory;
 function add(id,go,title,why,check,confidence){options.push({id,go,title,why,check,confidence,score:pref.votes?.[id]||0});}
 const valid=samples.filter(s=>s.ram!=null).slice(-60);
 if(valid.length>=10&&valid.filter(s=>s.ram>85).length>=valid.length*.75)
 add("memory","insights",t("Проверьте запас памяти","Inspect memory pressure"),t("Занято более 85% RAM в большинстве последних замеров.","Over 85% RAM in most recent samples."),t("Сравните выделенную память с пределом и активность подкачки. Не очищайте кеш.","Check commit headroom and paging before taking action."),true);
 if(volume()?.size&&volume().free/volume().size<.1)add("disk","insights",t("Проверьте прирост данных","Review disk growth"),gb(volume().free)+t(" свободно на системном томе."," free on the system drive."),t("Проверьте динамику перед переносом данных.","Review the trend before moving files."),true);
 if(state.drivers?.length)add("driver","driverCenter",t("Проверьте устройства","Inspect devices"),t("Устройств с кодом ошибки — ","Devices with error codes — ")+state.drivers.length,t("Проверьте класс и Hardware ID. Не обновляйте всё подряд.","Verify class and hardware ID before selecting an update."),true);
 if(latest.temp==null||latest.gpuTemp==null)add("sensors","insights",t("Уточните доступность датчиков","Check sensor coverage"),t("Не получена температура CPU или GPU.","Missing CPU or GPU temperature."),t("Проверьте источник сигнала. Нагрев по загрузке определить нельзя.","Check sensor availability. Load alone cannot establish temperature."),true);
 if(inv.battery)add("sleep","insights",t("Проверьте расход во сне","Inspect standby drain"),t("Обнаружена батарея.","Battery detected."),t("Сравните сеансы сна при одинаковом питании.","Compare sleep sessions under similar power conditions."));
 if(inv.gpuModels?.length)add("frames","frames",t("Проверьте плавность игры","Check frame pacing"),inv.gpuModels.join(", "),t("Сравните несколько повторов одной сцены с одинаковым лимитом кадров.","Compare repeated runs of one scene with the same frame limit."));
 add("safety","recovery",t("Проверьте возможность отката","Review rollback options"),t("Записей в истории — ","History entries — ")+state.history.length,t("Перед пробным режимом проверьте, какие параметры обратимы.","Review eligible settings before a trial."));
 return '<div class="stack">'+section(t("Что проверить","What to check"),'<p>'+t("Оценки меняют порядок советов только на этом ПК. Параметры Windows не изменяются.","Feedback only ranks suggestions locally. No settings are changed.")+'</p>'+btn("desk:forget",t("Сбросить предпочтения","Clear feedback"),"RotateCcw"),"Lightbulb")+
 options.sort((a,b)=>b.score-a.score).map(o=>section(esc(o.title),'<p>'+esc(o.why)+'</p><p>'+esc(o.check)+'</p><div class="actions">'+btn("go:"+o.go,pages()[o.go][1],"ArrowUpRight","primary")+btn("desk:vote:"+o.id+":1",t("Полезно","Helpful"),"Check")+btn("desk:vote:"+o.id+":-1",t("Реже","Less often"),"Minus")+badge(t("Приоритет ","Preference ")+o.score)+'</div>',o.confidence?"Activity":"Info")).join("")+'</div>';
}
