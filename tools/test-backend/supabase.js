/* TEST ENVIRONMENT stand-in for supabase-js.
   Answers the same calls the real app makes from this browser's storage. Not used in production. */
(function(){
  'use strict';
  var KEY='hcp_test_db_v1', PKEY='hcp_test_photos_v1', mem=null, photos=null;
  function seed(){ return { cur:null, seq:0,
    users:[{id:'t-manager',email:'manager@test',full_name:'Test Manager',role:'manager',on_job:true},
           {id:'t-crew',email:'crew@test',full_name:'Test Crew',role:'crew',on_job:true},
           {id:'t-client',email:'client@test',full_name:'Test Client',role:'client',on_job:true}],
    job:{id:'FS0183',title:'Scarabeo 9 Hull Clean',vessel:'Scarabeo 9',client:'Saipem',location:'Las Palmas',method:'CLIIN robot, no divers',draft:11.2,planned_days:null},
    status:{}, updates:[], findings:[], shift_events:[], daily_updates:[] }; }
  function load(){
    if(mem) return mem;
    try{ var r=localStorage.getItem(KEY); mem=r?JSON.parse(r):seed(); }catch(e){ mem=seed(); }
    var s=seed(); ['findings','shift_events','daily_updates','updates','day_notes'].forEach(function(k){ if(!mem[k]) mem[k]=[]; });
    if(!mem.status) mem.status={}; mem.job.title=s.job.title; if(mem.job.planned_days===undefined) mem.job.planned_days=null;
    return mem;
  }
  function save(){ try{ localStorage.setItem(KEY,JSON.stringify(mem)); }catch(e){} }
  function ph(){ if(photos) return photos; try{ var r=localStorage.getItem(PKEY); photos=r?JSON.parse(r):{}; }catch(e){ photos={}; } return photos; }
  function me(){ var d=load(); return d.users.filter(function(u){ return u.id===d.cur; })[0]||null; }
  function ok(data){ return Promise.resolve({data:data===undefined?null:data,error:null}); }
  function err(message,code){ return Promise.resolve({data:null,error:{message:message,code:code||'42501'}}); }
  var authCb=null, subs={cell_status:[],jobs:[],updates:[]};
  function emit(table,row){ (subs[table]||[]).forEach(function(f){ try{ f({new:row}); }catch(e){} }); }
  var EXTRA={findings:1,shift_events:1,daily_updates:1,day_notes:1};

  function Q(t){ this.t=t; this.f={}; this.one=false; this.op='select'; this.row=null; this.ord=null; }
  Q.prototype.select=function(){ return this; };
  Q.prototype.eq=function(k,v){ this.f[k]=v; return this; };
  Q.prototype.order=function(c,o){ this.ord=[c,!o||o.ascending!==false]; return this; };
  Q.prototype.limit=function(){ return this; };
  Q.prototype.maybeSingle=function(){ this.one=true; return this; };
  Q.prototype.single=function(){ this.one=true; return this; };
  Q.prototype.insert=function(r){ this.op='insert'; this.row=r; return this; };
  Q.prototype.update=function(r){ this.op='update'; this.row=r; return this; };
  Q.prototype['delete']=function(){ this.op='delete'; return this; };
  Q.prototype.run=function(){
    var d=load(), u=me(), t=this.t, f=this.f, self=this;
    var sees=u&&(u.role==='manager'||u.on_job), staff=sees&&u.role!=='client', mgr=u&&u.role==='manager';
    function match(r){ for(var k in f) if(String(r[k])!==String(f[k])) return false; return true; }
    if(EXTRA[t]){
      var rows=d[t];
      if(this.op==='select'){
        var out=rows.filter(match).filter(function(r){
          if(!sees) return false; if(staff) return true;
          if(t==='findings') return !!r.shared; if(t==='daily_updates') return r.status==='sent'; return false; });
        if(this.ord){ var c=this.ord[0], asc=this.ord[1]; out=out.slice().sort(function(a,b){ return (a[c]<b[c]?-1:a[c]>b[c]?1:0)*(asc?1:-1); }); }
        return ok(this.one?(out[0]||null):out);
      }
      if(!staff) return err('Not allowed');
      if(t==='daily_updates'&&this.row&&this.row.status==='sent'&&!mgr) return err('Managers only');
      if(this.op==='insert'){ var r=Object.assign({},this.row,{id:++d.seq,created_at:new Date().toISOString(),author_name:u.full_name,created_by:u.id}); rows.push(r); save(); return ok(this.one?r:[r]); }
      if(this.op==='update'){ rows.filter(match).forEach(function(r){ Object.assign(r,self.row); }); save(); return ok(null); }
      if(this.op==='delete'){ d[t]=rows.filter(function(r){ return !match(r); }); save(); return ok(null); }
    }
    if(t==='profiles'){ return ok(u&&u.id===f.id?{id:u.id,email:u.email,full_name:u.full_name,role:u.role}:null); }
    if(t==='jobs') return ok(sees?d.job:null);
    if(t==='cell_status') return ok(sees?Object.keys(d.status).map(function(k){ var s=d.status[k]; return {cell_id:k,status:s.s,updated_at:s.at,fr:s.fr==null?null:s.fr,pdr:s.pdr==null?null:s.pdr,photos:s.ph||[]}; }):[]);
    if(t==='updates') return ok(staff?d.updates.slice().sort(function(a,b){ return a.recorded_at<b.recorded_at?1:-1; }):[]);
    return ok(this.one?null:[]);
  };
  Q.prototype.then=function(res,rej){ return this.run().then(res,rej); };

  function fnUsers(b){
    var d=load(), u=me(), a=b.action;
    if(a==='setup_status') return ok({needs_setup:false});
    if(a==='request_link') return ok({ok:true});
    function fail(m){ return Promise.resolve({data:null,error:{message:m,context:{json:function(){ return Promise.resolve({error:m}); }}}}); }
    if(!u||u.role!=='manager') return fail('Managers only.');
    var t=d.users.filter(function(x){ return x.id===b.user_id; })[0];
    if(a==='list') return ok({users:d.users.map(function(x){ return {id:x.id,email:x.email,full_name:x.full_name,role:x.role,on_job:x.role==='manager'||x.on_job}; })});
    if(a==='create'){
      var em=String(b.email||'').toLowerCase();
      if(!b.full_name||em.indexOf('@')<1) return fail('Enter a name, a valid email and a role.');
      if(d.users.some(function(x){ return x.email===em; })) return fail('A user with this email address has already been registered');
      d.users.push({id:'t-'+(++d.seq),email:em,full_name:b.full_name,role:b.role,on_job:true}); save();
      return ok({ok:true,temp_password:'Test-'+Math.random().toString(36).slice(2,10)});
    }
    if(!t) return fail('No user given.');
    if(a==='set_role'){ t.role=b.role; save(); return ok({ok:true}); }
    if(a==='set_member'){ t.on_job=!!b.on; save(); return ok({ok:true}); }
    if(a==='reset_password') return ok({ok:true,temp_password:'Test-'+Math.random().toString(36).slice(2,10)});
    if(a==='delete'){ d.users=d.users.filter(function(x){ return x.id!==t.id; }); save(); return ok({ok:true}); }
    return fail('Unknown action.');
  }

  var client={
    auth:{
      onAuthStateChange:function(cb){ authCb=cb; var u=me(); setTimeout(function(){ cb('INITIAL_SESSION',u?{user:{id:u.id}}:null); },0); return {data:{subscription:{unsubscribe:function(){}}}}; },
      signInWithPassword:function(c){ var d=load(), u=d.users.filter(function(x){ return x.email===String(c.email).toLowerCase(); })[0];
        if(!u) return Promise.resolve({data:null,error:{message:'Invalid login credentials'}});
        d.cur=u.id; save(); setTimeout(function(){ authCb&&authCb('SIGNED_IN',{user:{id:u.id}}); },0); return ok({}); },
      signOut:function(){ var d=load(); d.cur=null; save(); setTimeout(function(){ authCb&&authCb('SIGNED_OUT',null); },0); return ok({}); },
      updateUser:function(){ return ok({}); },
      getSession:function(){ var u=me(); return ok({session:u?{user:{id:u.id}}:null}); },
      verifyOtp:function(c){ if(c.token_hash!=='test-ok') return Promise.resolve({data:null,error:{message:'Email link is invalid or has expired'}});
        var d=load(), u=d.users.filter(function(x){ return x.role==='client'; })[0]; d.cur=u.id; save(); setTimeout(function(){ authCb&&authCb('SIGNED_IN',{user:{id:u.id}}); },0); return ok({user:{id:u.id}}); }
    },
    from:function(t){ return new Q(t); },
    rpc:function(name,a){
      var d=load(), u=me();
      if(name==='record_update'){
        if(!u||(u.role!=='manager'&&u.role!=='crew')) return err('Not allowed to record updates');
        if(u.role!=='manager'&&!u.on_job) return err('Not a member of this job');
        if(d.updates.some(function(x){ return x.client_uuid===a.p_uuid; })) return ok();
        var now=new Date().toISOString();
        d.updates.push({id:++d.seq,recorded_at:a.p_recorded_at||now,author_name:u.full_name,label:a.p_label,cell_ids:a.p_cells,status:a.p_status,note:a.p_note,fr:a.p_fr==null?null:a.p_fr,pdr:a.p_pdr==null?null:a.p_pdr,photos:a.p_photos||[],client_uuid:a.p_uuid});
        a.p_cells.forEach(function(c){
          var old=d.status[c]||{}, s={s:a.p_status,at:now};
          if(a.p_status===2){ s.fr=a.p_fr==null?null:a.p_fr; s.pdr=a.p_pdr==null?null:a.p_pdr; s.ph=a.p_photos||[]; }
          else if(a.p_status===3){ s.fr=old.fr; s.pdr=old.pdr; s.ph=old.ph||[]; s.at=old.at||now; }
          d.status[c]=s;
        });
        save();
        a.p_cells.forEach(function(c){ var s=d.status[c]; emit('cell_status',{cell_id:c,status:s.s,updated_at:s.at,fr:s.fr==null?null:s.fr,pdr:s.pdr==null?null:s.pdr,photos:s.ph||[]}); });
        emit('updates',{});
        return ok();
      }
      if(name==='set_draft'){ if(!u||u.role!=='manager') return err('Managers only'); d.job.draft=a.p_draft; save(); emit('jobs',d.job); return ok(); }
      if(name==='set_plan'){ if(!u||u.role!=='manager') return err('Managers only'); d.job.planned_days=a.p_days; save(); emit('jobs',d.job); return ok(); }
      return err('Unknown function','PGRST202');
    },
    channel:function(){ var ch={ on:function(ev,f,cb){ if(subs[f.table]) subs[f.table].push(cb); return ch; }, subscribe:function(cb){ setTimeout(function(){ cb&&cb('SUBSCRIBED'); },80); return ch; } }; return ch; },
    removeChannel:function(){ subs={cell_status:[],jobs:[],updates:[]}; },
    functions:{ invoke:function(n,o){ n=String(n).split('?')[0]; var b=(o&&o.body)||{};
      if(n==='clear-job'){ var d0=load(), u0=me(); if(!u0||u0.role!=='manager') return err('Managers only.'); if(String(b.confirm).toUpperCase()!==String(b.job_id).toUpperCase()) return err('Type the job number exactly to confirm.');
        d0.status={}; d0.updates=[]; d0.findings=[]; d0.shift_events=[]; d0.daily_updates=[]; d0.day_notes=[]; save(); return ok({ok:true}); }
      if(n==='send-daily-update'){ var d=load(), u=me(), row=d.daily_updates.filter(function(x){ return x.id===b.id; })[0];
        if(!u||u.role!=='manager') return err('Managers only.');
        if(!row||row.status!=='sent') return err('Approve the update before emailing it.');
        if(row.emailed_at) return ok({ok:true,already:true,to:row.emailed_to});
        var to=d.users.filter(function(x){ return x.role==='client'&&x.on_job; }).map(function(x){ return x.email; });
        if(!to.length){ row.email_error='No client users are on this job yet.'; save(); return err(row.email_error); }
        row.emailed_at=new Date().toISOString(); row.emailed_to=to; row.email_error=null; save(); return ok({ok:true,to:to}); }
      return fnUsers(b); } }
  };
  window.supabase={ createClient:function(){ return client; } };
  window.HCP_TEST={
    reset:function(){ var cur=load().cur; mem=seed(); save(); photos={}; try{ localStorage.removeItem(PKEY); Object.keys(localStorage).forEach(function(k){ if(k.indexOf('hcp_')===0&&k!==KEY) localStorage.removeItem(k); }); }catch(e){} if(cur&&authCb) authCb('SIGNED_OUT',null); },
    savePhoto:function(dataUrl){ var p=ph(), id='ph'+Date.now().toString(36)+Math.random().toString(36).slice(2,6); p[id]=dataUrl; try{ localStorage.setItem(PKEY,JSON.stringify(p)); }catch(e){ window.HCP_TEST.full=true; } return id; },
    photo:function(id){ return ph()[id]||''; }, full:false
  };
})();
