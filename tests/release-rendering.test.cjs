const puppeteer=require('puppeteer');
const assert=require('node:assert/strict');
const {loadShell}=require('./web-shell-fixture.cjs');
(async()=>{
    const browser=await puppeteer.launch({headless:true});
    try {
        const page=await browser.newPage();
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        await loadShell(page);
        const data=await page.evaluate(async()=>{
            const canvas=document.createElement('canvas');
            canvas.width=50;
            canvas.height=20;
            const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
            const file=new File([blob],'sample.png',{type:'image/png'});
            await previewEditUserPhoto({files:[file]});
            const avatar=document.getElementById('editAvatarPreview');
            await avatar.decode();
            window.EmployeeDocumentRecognition={extractBusinessCard:async()=>({name:'Sample'})};
            await handleClientBusinessCardUpload(file);
            const rendered=document.createElement('div');
            currentUser={id:'viewer'};
            rendered.innerHTML=projectTodoList([{id:'t-01',title:'Design & Review <June>',assignee_ids:['viewer'],status:'OPEN',due_at:'2026-12-14T14:00:00Z'}],{id:'p-01'},true);
            const calls=[];
            window.toggleProjectTodo=(...args)=>calls.push(args);
            window.deleteProjectTodo=(...args)=>calls.push(args);
            rendered.querySelector('.project-todo-check').click();
            rendered.querySelector('.project-todo-delete').click();
            return [avatar.naturalWidth,avatar.naturalHeight,rendered.querySelector('strong').textContent,calls];
        });
        assert.deepEqual(data,[50,20,'Design & Review <June>',[['p-01','t-01',true],['p-01','t-01']]]);
        await page.waitForFunction(()=>document.querySelector('#crmClientBusinessCardImage').naturalWidth===50,{timeout:4000});
        assert.deepEqual(errors,[]);
        console.log('PASS decoded previews and project actions');
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
