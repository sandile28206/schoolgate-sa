var K="sg_sa_v1",db,mem=null,w=null,step=1,openApp=null,tab="apps",sdt="apps",appSearch="",appFilter="";
var GR=[8,9,10,11,12],STR=["Science","Commerce","General"],PR=["Gauteng","Western Cape","KwaZulu-Natal","Eastern Cape","Limpopo","Mpumalanga","North West","Free State","Northern Cape"];
var STAT=["Draft","Submitted","Under Review","Documents Pending","Documents Verified","Academic Assessment Pending","Qualified","Not Qualified","Waitlisted","Provisionally Accepted","Accepted","Rejected"];
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function now(){return new Date().toISOString().slice(0,16).replace("T"," ")}
var db={users:[],schools:[],apps:[],notes:[],log:[],me:null,stats:{}},TOKEN=null,previewUrl=null;
function apiUrl(p){return(window.SG_API_BASE||"").replace(/\/+$/,"")+"/api"+p}
try{TOKEN=sessionStorage.getItem("sg_tok")}catch(e){}
function setTok(t){TOKEN=t;try{t?sessionStorage.setItem("sg_tok",t):sessionStorage.removeItem("sg_tok")}catch(e){}}
function save(){}
async function api(p,o){o=o||{};var h={},body=o.body;if(TOKEN)h.Authorization="Bearer "+TOKEN;if(body&&!(body instanceof FormData)){h["Content-Type"]="application/json";body=JSON.stringify(body)}
 var r=await fetch(apiUrl(p),{method:o.method||"GET",headers:h,body:body}),d={};try{d=await r.json()}catch(e){}
 if(r.status===401&&TOKEN){setTok(null)}if(!r.ok)throw new Error(d.error||"Request failed ("+r.status+")");return d}
async function load(){var d=await api("/bootstrap");db.users=d.me?[d.me]:[];db.me=d.me?d.me.id:null;db.schools=d.schools;db.apps=d.apps;db.notes=d.notes;db.log=d.log;db.stats=d.stats;if(!d.me&&TOKEN)setTok(null)}
function me(){return db.users.filter(function(u){return u.id===db.me})[0]||null}
function sch(id){return db.schools.filter(function(s){return s.id===id})[0]}
function log(t){db.log.unshift({t:t,at:now()});db.log=db.log.slice(0,100)}
function note(uid_,t){db.notes.unshift({u:uid_,t:t,at:now()})}
function toast(m){var t=document.getElementById("toast");t.textContent=m;t.style.display="block";clearTimeout(toast.h);toast.h=setTimeout(function(){t.style.display="none"},3200)}
function $(i){return document.getElementById(i)}function v(i){var e=$(i);return e?e.value.trim():""}
function tagc(s){return /Accepted$|Verified|Qualified$|approved|Meets/i.test(s)&&!/Not|Provisional/.test(s)?"ok":/Reject|Not Q|Below|suspend/i.test(s)?"bad":/Pending|Wait|Provisional|Review|Missing|Draft|Replacement/i.test(s)?"wn":""}
function tag(s){return '<span class="tag '+tagc(s)+'">'+esc(s)+"</span>"}
function setStatus(a,s,by,reason){a.status=s;a.history.push({s:s,at:now(),by:by,reason:reason||""})}
function closePreview(){var e=document.getElementById("docPreview");if(e)e.remove();if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null}}
function showPreview(url,name,contentType){closePreview();previewUrl=url;var image=/^image\//i.test(contentType)||/\.(jpe?g|png)$/i.test(name);var content=image?'<img src="'+esc(url)+'" alt="'+esc(name)+'">':'<iframe src="'+esc(url)+'" title="'+esc(name)+'"></iframe>';
 document.body.insertAdjacentHTML("beforeend",' <div id="docPreview" class="preview-backdrop" role="dialog" aria-modal="true" aria-label="Document preview"><div class="preview-dialog"><div class="preview-head"><h3>'+esc(name)+"</h3><button class=\"b o s\" data-a=\"closepreview\">Close</button></div><div class=\"preview-body\">"+content+"</div></div></div>");
}
// ---------- assessment ----------
function assess(a){var s=sch(a.schoolId),q=s.req,it=[],res="MEETS REQUIREMENTS";
 if(!a.marks.length)return{r:"MISSING INFORMATION",items:["No marks captured yet. Enter them manually from the uploaded report."],v:q.v};
 var sum=0;a.marks.forEach(function(m){sum+=+m.m});var avg=sum/a.marks.length;
 it.push("Average "+avg.toFixed(1)+"% against required "+q.minAvg+"%: "+(avg>=q.minAvg?"met":"NOT met"));if(avg<q.minAvg)res="BELOW REQUIREMENTS";
 Object.keys(q.subs).forEach(function(k){var m=a.marks.filter(function(x){return x.s.toLowerCase()===k.toLowerCase()})[0];
  if(!m){it.push(k+": no mark found, needs manual review");if(res==="MEETS REQUIREMENTS")res="REQUIRES MANUAL REVIEW"}
  else if(+m.m<q.subs[k]){it.push(k+": "+m.m+"% is below "+q.subs[k]+"%");res="BELOW REQUIREMENTS"}else it.push(k+": "+m.m+"% meets "+q.subs[k]+"%")});
 if(a.grade>=11)it.push("Subject continuity: compare with the learner’s previous subject choices (manual check).");
 if(!(a.docs.filter(function(d){return d.kind==="School report"})[0]))res="MISSING INFORMATION";
 return{r:res,items:it,v:q.v}}
// ---------- views ----------
function navr(){var u=me(),h='<span class="logo" data-a="go" data-id="home">School<b>Gate</b> SA</span><a class="l" data-a="go" data-id="schools">Find schools</a>';
 if(u)h+='<a class="l" data-a="go" data-id="dash">Dashboard</a><button class="b o s" data-a="out">Log out ('+esc(u.name.split(" ")[0])+")</button>";
 else h+='<a class="l" data-a="go" data-id="regschool">Register a school</a><a class="l" data-a="go" data-id="login">Log in</a><button class="b s" data-a="go" data-id="register">Create account</button>';
 $("nav").innerHTML=h}
function home(){var ap=db.schools.filter(function(s){return s.status==="approved"}).length;
 return '<div class="hero"><h1>One application. Every school.</h1><p>Find high schools across South Africa, apply for Grade 8 to 12, upload your latest report and track every application from one account.</p><button class="b g" data-a="go" data-id="schools">Browse schools</button> <button class="b o" style="color:#fff;border-color:#fff" data-a="go" data-id="register">Create parent account</button></div>'+
 '<div class="w"><div class="grid"><div class="c k"><div class="st">'+ap+'</div><div class="mu">Approved schools</div></div><div class="c k"><div class="st">'+(db.stats.apps||0)+'</div><div class="mu">Applications submitted</div></div><div class="c k"><div class="st">5</div><div class="mu">Grades supported (8 to 12)</div></div></div>'+
 '<h2 style="margin-top:2rem">How it works</h2><div class="grid"><div class="c"><h3>1. Discover</h3>Search by province, district or grade.</div><div class="c"><h3>2. Apply</h3>An 8-step form with drafts, uploads and a reference number.</div><div class="c"><h3>3. Track</h3>See a separate status for each school and accept offers online.</div></div>'+
 '</div>'}
var F={q:"",p:"",g:""};
function schools(){var l=db.schools.filter(function(s){return s.status==="approved"&&(!F.q||(s.name+" "+s.dist).toLowerCase().indexOf(F.q.toLowerCase())>-1)&&(!F.p||s.prov===F.p)&&(!F.g||s.grades.indexOf(+F.g)>-1)});
 var h='<div class="w"><h2>School directory</h2><div class="row"><input id="fq" placeholder="School name or district" value="'+esc(F.q)+'"><select id="fp"><option value="">All provinces</option>'+PR.map(function(p){return"<option"+(F.p===p?" selected":"")+">"+p+"</option>"}).join("")+'</select><select id="fg"><option value="">Any grade</option>'+GR.map(function(g){return'<option value="'+g+'"'+(F.g==g?" selected":"")+">Grade "+g+"</option>"}).join("")+'</select><button class="b" data-a="filter">Search</button></div><br><div class="grid">';
 l.forEach(function(s){var open=s.open<=new Date().toISOString().slice(0,10)&&s.close>=new Date().toISOString().slice(0,10);
  h+='<div class="c k"><h3>'+esc(s.name)+'</h3><div class="mu">'+esc(s.dist)+", "+esc(s.prov)+'</div><p>Grades: '+s.grades.join(", ")+'<br>Admission: average '+s.req.minAvg+"%"+Object.keys(s.req.subs).map(function(k){return", "+esc(k)+" "+s.req.subs[k]+"%"}).join("")+'<br>Applications: '+esc(s.open)+" to "+esc(s.close)+" "+tag(open?"Open":"Closed")+(s.ann?'<br><i class="mu">'+esc(s.ann)+"</i>":"")+'</p><button class="b g" data-a="apply" data-id="'+s.id+'"'+(open?"":" disabled")+">Apply now</button></div>"});
 return h+(l.length?"":'<p class="mu">No schools match your search.</p>')+"</div></div>"}
function authv(reg){return '<div class="w" style="max-width:460px"><h2>'+(reg?"Create parent / guardian account":"Log in")+"</h2>"+(reg?'<label>Full name</label><input id="n">':"")+'<label>Email</label><input id="e" type="email"><label>Password (min 8 characters)</label><input id="p" type="password">'+
 (reg?'<label style="font-weight:400"><input type="checkbox" id="c" style="width:auto"> I consent to my and my child’s personal information being processed under POPIA for admission purposes only. Documents are visible only to the schools I apply to.</label>':"")+'<div class="err" id="er"></div><button class="b" data-a="'+(reg?"reg":"login")+'">'+(reg?"Create account":"Log in")+"</button></div>"}
function regschool(){return '<div class="w" style="max-width:640px"><h2>Register your school</h2><p class="mu">The platform administrator must approve your school before you can publish applications.</p><label>Official school name</label><input id="n"><div class="row"><div><label>EMIS number</label><input id="m"></div><div><label>Province</label><select id="pv">'+PR.map(function(p){return"<option>"+p+"</option>"}).join("")+'</select></div></div><div class="row"><div><label>District</label><input id="d"></div><div><label>School type</label><select id="ty"><option>Public</option><option>Independent</option></select></div></div><div class="row"><div><label>Representative name</label><input id="rn"></div><div><label>Official email (becomes your login)</label><input id="e" type="email"></div></div><label>Password (min 8)</label><input id="p" type="password"><div class="err" id="er"></div><button class="b" data-a="regs">Submit for approval</button></div>'}
function wiz(){var s=sch(w.schoolId),h='<div class="w" style="max-width:700px"><h2>Apply to '+esc(s.name)+'</h2><div class="steps">'+[1,2,3,4,5,6,7,8].map(function(i){return'<i class="'+(i<=step?"on":"")+'"></i>'}).join("")+'</div><div class="mu">Step '+step+" of 8</div>";
 if(step===1)h+='<div class="c"><b>'+esc(s.name)+"</b><br>"+esc(s.dist)+", "+esc(s.prov)+'</div><label>Change school</label><select id="sc">'+db.schools.filter(function(x){return x.status==="approved"}).map(function(x){return'<option value="'+x.id+'"'+(x.id===w.schoolId?" selected":"")+">"+esc(x.name)+"</option>"}).join("")+"</select>";
 if(step===2)h+='<label>Full name</label><input id="sn" value="'+esc(w.student.name)+'"><div class="row"><div><label>Date of birth</label><input id="sd" type="date" value="'+esc(w.student.dob)+'"></div><div><label>ID / passport no.</label><input id="si" value="'+esc(w.student.id)+'"></div><div><label>Gender</label><select id="sg"><option>'+["","Female","Male","Other"].join("</option><option>")+"</option></select></div></div><label>Residential address</label><input id=\"sa\" value=\""+esc(w.student.addr)+'"><div class="row"><div><label>Previous school</label><input id="sp" value="'+esc(w.student.prev)+'"></div><div><label>Current grade</label><select id="sc2">'+["7","8","9","10","11"].map(function(g){return"<option"+(w.student.cur===g?" selected":"")+">"+g+"</option>"}).join("")+"</select></div></div>";
 if(step===3)h+='<label>Parent / guardian name</label><input id="gn" value="'+esc(w.guardian.name)+'"><div class="row"><div><label>Contact number</label><input id="gp" value="'+esc(w.guardian.phone)+'"></div><div><label>Email</label><input id="ge" type="email" value="'+esc(w.guardian.email||me().email)+'"></div></div><label>Relationship</label><select id="gr">'+["Mother","Father","Guardian","Other"].map(function(r){return"<option"+(w.guardian.rel===r?" selected":"")+">"+r+"</option>"}).join("")+"</select>";
 if(step===4)h+='<label>Grade applying for</label><select id="gd">'+s.grades.map(function(g){return"<option"+(w.grade==g?" selected":"")+' value="'+g+'">Grade '+g+"</option>"}).join("")+'</select><p class="mu">Grades 8 and 9 do not need a stream. Grades 10 to 12 choose a stream next.</p>';
 if(step===5)h+=w.grade>=10?'<label>Academic stream</label><select id="stm">'+STR.map(function(t){return"<option"+(w.stream===t?" selected":"")+">"+t+"</option>"}).join("")+"</select>"+(w.grade>=11?'<p class="mu">Grade 11 and 12: the school will also check subject continuity.</p>':""):'<div class="c">Grade '+w.grade+" applications do not need a stream. Click Next.</div>";
 if(step===6){h+='<p class="mu">PDF, JPG or PNG, max 5 MB each. Your latest school report is required.</p>';["School report","Birth certificate","Proof of residence"].forEach(function(k,i){var d=w.docs.filter(function(x){return x.kind===k})[0];h+="<label>"+k+(i===0?" *":"")+'</label><input type="file" data-k="'+k+'" accept=".pdf,.jpg,.jpeg,.png">'+(d?'<div class="mu">Attached: '+esc(d.name)+"</div>":"")})}
 if(step===7)h+='<div class="c"><b>Student:</b> '+esc(w.student.name)+" ("+esc(w.student.dob)+")<br><b>Guardian:</b> "+esc(w.guardian.name)+", "+esc(w.guardian.phone)+"<br><b>School:</b> "+esc(s.name)+"<br><b>Grade:</b> "+w.grade+(w.stream?" · "+esc(w.stream):"")+"<br><b>Documents:</b> "+(w.docs.map(function(d){return esc(d.kind)}).join(", ")||"none")+"</div>";
 if(step===8)h+='<div class="c"><p>By submitting, you confirm the information is correct and consent to the school processing it for admission under POPIA. A qualifying mark does not guarantee a place.</p></div>';
 return h+'<div class="err" id="er"></div><div class="row" style="margin-top:1rem"><button class="b o" data-a="prev"'+(step===1?" disabled":"")+'>Previous</button><button class="b o" data-a="draft">Save draft</button><button class="b" data-a="next">'+(step===8?"Submit application":"Next")+"</button></div></div>"}
function collect(){var e="";
 if(step===1){var x=v("sc");if(x&&x!==w.schoolId){w.schoolId=x;w.grade=sch(x).grades[0]}}
 if(step===2){var t=w.student;t.name=v("sn");t.dob=v("sd");t.id=v("si");t.gender=v("sg");t.addr=v("sa");t.prev=v("sp");t.cur=v("sc2");if(!t.name||!t.dob||!t.addr||!t.prev)e="Please complete name, date of birth, address and previous school."}
 if(step===3){var g=w.guardian;g.name=v("gn");g.phone=v("gp");g.email=v("ge");g.rel=v("gr");if(!g.name||!/^[0-9+ ]{9,15}$/.test(g.phone)||!/\S+@\S+\.\S+/.test(g.email))e="Enter a name, a valid phone number and a valid email."}
 if(step===4){w.grade=+v("gd");if(w.grade<10)w.stream=""}
 if(step===5&&w.grade>=10)w.stream=v("stm");
 if(step===6&&!w.docs.filter(function(d){return d.kind==="School report"})[0])e="Please upload the latest school report.";
 return e}
function pdash(){var u=me(),mine=db.apps.filter(function(a){return a.parentId===u.id}),n=db.notes.filter(function(x){return x.u===u.id});
 var h='<div class="w"><h2>My applications</h2><button class="b g" data-a="go" data-id="schools">Apply to another school</button><div class="tw" style="margin-top:1rem"><table><tr><th>Reference</th><th>School</th><th>Student</th><th>Grade</th><th>Status</th><th></th></tr>';
 mine.forEach(function(a){h+="<tr><td>"+esc(a.ref)+"</td><td>"+esc(sch(a.schoolId).name)+"</td><td>"+esc(a.student.name)+"</td><td>"+a.grade+(a.stream?" "+esc(a.stream):"")+"</td><td>"+tag(a.status)+"</td><td>"+(a.status==="Draft"?'<button class="b s" data-a="resume" data-id="'+a.id+'">Continue</button>':'<button class="b o s" data-a="view" data-id="'+a.id+'">Open</button>')+"</td></tr>"});
 h+="</table></div>"+(mine.length?"":'<p class="mu">No applications yet.</p>');
 if(openApp){var a=db.apps.filter(function(x){return x.id===openApp})[0];if(a&&a.parentId===u.id){h+='<div class="c k" style="margin-top:1rem"><h3>'+esc(a.ref)+" · "+esc(sch(a.schoolId).name)+"</h3>"+tag(a.status)+"<h3 style='margin-top:1rem'>Documents</h3>";
  a.docs.forEach(function(d,i){h+="<div>"+esc(d.kind)+": "+esc(d.name)+" "+tag(d.status)+(/Rejected|Replacement/.test(d.status)?' <input type="file" style="width:auto" data-rep="'+esc(d.kind)+'" accept=".pdf,.jpg,.jpeg,.png">':"")+"</div>"});
  if(a.status==="Provisionally Accepted")h+='<p><b>You have an admission offer.</b></p><button class="b g" data-a="accept" data-id="'+a.id+'">Accept offer</button>';
  if(a.status==="Accepted"||a.status==="Provisionally Accepted")h+='<h3 style="margin-top:1rem">Admission letter</h3><div class="letter">Dear '+esc(a.guardian.name)+",<br><br>"+esc(sch(a.schoolId).name)+" is pleased to offer "+esc(a.student.name)+" a place in Grade "+a.grade+(a.stream?" ("+esc(a.stream)+")":"")+" (ref "+esc(a.ref)+").<br><br>Principal’s office</div>";
  if(a.status==="Rejected"||a.status==="Waitlisted")h+="<p>"+(a.status==="Rejected"?"Reason: "+esc(a.history[a.history.length-1].reason):"You are on the waitlist.")+"</p>";
  h+="<h3 style='margin-top:1rem'>History</h3>"+a.history.map(function(x){return'<div class="mu">'+esc(x.at)+" · "+esc(x.s)+"</div>"}).join("")+"</div>"}}
 h+="<h3 style='margin-top:1.5rem'>Notifications</h3>"+(n.slice(0,8).map(function(x){return'<div class="mu">'+esc(x.at)+" – "+esc(x.t)+"</div>"}).join("")||'<div class="mu">None yet.</div>');return h+"</div>"}
function sdash(){var u=me(),s=sch(u.schoolId),A=db.apps.filter(function(a){return a.schoolId===s.id&&a.status!=="Draft"});
 var cnt=function(f){return A.filter(f).length},acc=cnt(function(a){return/Accepted/.test(a.status)});
 var h='<div class="w"><h2>'+esc(s.name)+" "+tag(s.status)+'</h2><div class="tabs">'+[["apps","Applications"],["set","Requirements & settings"]].map(function(t){return'<button class="'+(sdt===t[0]?"on":"")+'" data-a="stab" data-id="'+t[0]+'">'+t[1]+"</button>"}).join("")+"</div>";
 if(s.status!=="approved")return h+'<div class="c">Your school is awaiting platform approval. Applications will appear once approved.</div></div>';
 if(sdt==="set")return h+settings(s)+"</div>";
 h+='<div class="grid">';[["Total",A.length],["Pending",cnt(function(a){return/Submitted|Under|Pending/.test(a.status)})],["Accepted",acc],["Rejected",cnt(function(a){return a.status==="Rejected"})],["Qualified",cnt(function(a){return a.status==="Qualified"})],["Places left",Math.max(0,s.cap-acc-cnt(function(a){return a.status==="Provisionally Accepted"}))]].forEach(function(k){h+='<div class="c k"><div class="st">'+k[1]+'</div><div class="mu">'+k[0]+"</div></div>"});
 h+='</div><div class="grid" style="margin-top:1rem"><div class="c"><h3>By grade</h3>'+GR.map(function(g){var n=cnt(function(a){return a.grade===g});return'<div class="bar"><b style="width:3.5rem">Gr '+g+'</b><span style="width:'+n*30+'px"></span>'+n+"</div>"}).join("")+'</div><div class="c"><h3>By stream</h3>'+STR.map(function(t){var n=cnt(function(a){return a.stream===t});return'<div class="bar"><b style="width:5.5rem">'+t+'</b><span style="width:'+n*30+'px"></span>'+n+"</div>"}).join("")+"</div></div>";
 h+='<h3 style="margin-top:1.5rem">Applications</h3><div class="row"><input id="aq" placeholder="Search name or reference"><select id="af"><option value="">All statuses</option>'+STAT.slice(1).map(function(x){return"<option>"+x+"</option>"}).join("")+'</select><button class="b" data-a="afilter">Filter</button></div><div class="tw"><table><tr><th>Ref</th><th>Student</th><th>Grade</th><th>Status</th><th></th></tr>';
 var q=appSearch.toLowerCase(),f=appFilter;
 A.filter(function(a){return(!q||(a.student.name+a.ref).toLowerCase().indexOf(q)>-1)&&(!f||a.status===f)}).forEach(function(a){h+="<tr><td>"+esc(a.ref)+"</td><td>"+esc(a.student.name)+"</td><td>"+a.grade+(a.stream?" "+esc(a.stream):"")+"</td><td>"+tag(a.status)+'</td><td><button class="b s" data-a="review" data-id="'+a.id+'">Review</button></td></tr>'});
 h+="</table></div>";
 if(openApp){var a=db.apps.filter(function(x){return x.id===openApp&&x.schoolId===s.id})[0];if(a){var as=assess(a);
  h+='<div class="c k" style="margin-top:1rem"><h3>'+esc(a.student.name)+" · "+esc(a.ref)+"</h3>"+tag(a.status)+'<div class="mu">DOB '+esc(a.student.dob)+" · ID "+esc(a.student.id)+" · Previous school "+esc(a.student.prev)+" · Guardian "+esc(a.guardian.name)+" "+esc(a.guardian.phone)+"</div><h3 style='margin-top:1rem'>Documents</h3>";
  a.docs.forEach(function(d,i){h+="<div>"+esc(d.kind)+": "+esc(d.name)+" "+tag(d.status)+' <button class="b o s" data-a="viewdoc" data-id="'+d.id+'" data-n="'+esc(d.name)+'">Preview</button> <button class="b o s" data-a="dl" data-id="'+d.id+'" data-n="'+esc(d.name)+'">Download</button> <button class="b s" data-a="doc" data-id="'+d.id+'" data-s="Verified">Verify</button> <button class="b o s" data-a="doc" data-id="'+d.id+'" data-s="Rejected">Reject</button> <button class="b o s" data-a="doc" data-id="'+d.id+'" data-s="Replacement required">Replace</button></div>'});
  h+="<h3 style='margin-top:1rem'>Marks (correct or enter from the report)</h3><div class=\"tw\"><table><tr><th>Subject</th><th>Mark %</th><th></th></tr>"+a.marks.map(function(m,i){return"<tr><td>"+esc(m.s)+'</td><td><input type="number" min="0" max="100" value="'+esc(m.m)+'" data-mk="'+i+'" style="width:5rem"></td><td><button class="b o s" data-a="delmk" data-id="'+i+'">Remove</button></td></tr>'}).join("")+'</table></div><div class="row"><input id="ms" placeholder="Subject"><input id="mm" type="number" placeholder="Mark" min="0" max="100"><button class="b s" data-a="addmk">Add mark</button></div>';
  h+="<h3 style='margin-top:1rem'>Assessment (rules v"+as.v+") "+tag(as.r)+"</h3>"+as.items.map(function(x){return'<div class="mu">• '+esc(x)+"</div>"}).join("")+'<div class="mu">This assists staff only. The final decision is yours.</div>';
  h+='<label>Internal comment</label><div class="row"><input id="cm"><button class="b s" data-a="comment">Add</button></div>'+a.comments.map(function(c){return'<div class="mu">'+esc(c.at)+" · "+esc(c.by)+": "+esc(c.t)+"</div>"}).join("");
  h+='<label>Reason (required for rejection or document requests)</label><input id="rs"><div class="row" style="margin-top:.6rem">'+[["Under Review","b o s"],["Qualified","b o s"],["Not Qualified","b o s"],["Documents Pending","b o s"],["Provisionally Accepted","b g s"],["Waitlisted","b o s"],["Rejected","b r s"]].map(function(x){return'<button class="'+x[1]+'" data-a="decide" data-s="'+x[0]+'">'+(x[0]==="Provisionally Accepted"?"Issue offer":x[0])+"</button>"}).join("")+'</div><div class="err" id="er"></div><h3>History</h3>'+a.history.map(function(x){return'<div class="mu">'+esc(x.at)+" · "+esc(x.s)+" · "+esc(x.by)+(x.reason?" · "+esc(x.reason):"")+"</div>"}).join("")+"</div>"}}
 return h+"</div>"}
function settings(s){return '<div class="c"><h3>Admission requirements (version '+s.req.v+')</h3><div class="row"><div><label>Minimum average %</label><input id="ra" type="number" value="'+s.req.minAvg+'"></div><div><label>Capacity</label><input id="rc" type="number" value="'+s.cap+'"></div></div><label>Required subject minimums (e.g. Mathematics:50, English:50)</label><input id="rsu" value="'+esc(Object.keys(s.req.subs).map(function(k){return k+":"+s.req.subs[k]}).join(", "))+'"><div class="row"><div><label>Applications open</label><input id="ro" type="date" value="'+s.open+'"></div><div><label>Applications close</label><input id="rcl" type="date" value="'+s.close+'"></div></div><label>Grades offered</label><div class="row">'+GR.map(function(g){return'<label style="font-weight:400"><input type="checkbox" class="rg" value="'+g+'" style="width:auto"'+(s.grades.indexOf(g)>-1?" checked":"")+"> Gr "+g+"</label>"}).join("")+'</div><label>Announcement</label><input id="ran" value="'+esc(s.ann)+'"><br><button class="b" data-a="saveset">Save (creates a new rules version)</button></div>'}
function adash(){var h='<div class="w"><h2>Platform administration</h2><div class="grid">',S=db.schools,A=db.apps.filter(function(a){return a.status!=="Draft"});
 [["Schools",S.length],["Awaiting approval",S.filter(function(s){return s.status==="pending"}).length],["Applications",db.stats.apps||0],["Users",db.stats.users||0]].forEach(function(k){h+='<div class="c k"><div class="st">'+k[1]+'</div><div class="mu">'+k[0]+"</div></div>"});
 h+='</div><h3 style="margin-top:1.5rem">Schools</h3><div class="tw"><table><tr><th>School</th><th>EMIS</th><th>Province</th><th>Apps</th><th>Status</th><th></th></tr>';
 S.forEach(function(s){h+="<tr><td>"+esc(s.name)+"</td><td>"+esc(s.emis)+"</td><td>"+esc(s.prov)+"</td><td>"+(s.appCount||0)+"</td><td>"+tag(s.status)+"</td><td>"+(s.status!=="approved"?'<button class="b s" data-a="sstat" data-id="'+s.id+'" data-s="approved">Approve</button> ':"")+(s.status==="approved"?'<button class="b r s" data-a="sstat" data-id="'+s.id+'" data-s="suspended">Suspend</button>':"")+"</td></tr>"});
 h+='</table></div><h3 style="margin-top:1.5rem">Received documents</h3><div class="tw"><table><tr><th>Reference</th><th>Student</th><th>School</th><th>Document</th><th>Status</th><th></th></tr>';
 var docs=0;
 A.forEach(function(a){(a.docs||[]).forEach(function(d){docs++;h+="<tr><td>"+esc(a.ref)+"</td><td>"+esc(a.student.name)+"</td><td>"+esc(sch(a.schoolId)?sch(a.schoolId).name:"")+"</td><td>"+esc(d.kind)+" · "+esc(d.name)+"</td><td>"+tag(d.status)+"</td><td><button class=\"b o s\" data-a=\"viewdoc\" data-id=\""+esc(d.id)+"\" data-n=\""+esc(d.name)+"\">Preview</button> <button class=\"b s\" data-a=\"dl\" data-id=\""+esc(d.id)+"\" data-n=\""+esc(d.name)+"\">Download</button></td></tr>"})});
 h+="</table></div>"+(docs?'':'<p class="mu">No documents received yet.</p>');
 h+='<h3 style="margin-top:1.5rem">Recent activity</h3>'+(db.log.slice(0,10).map(function(x){return'<div class="mu">'+esc(x.at)+" · "+esc(x.t)+"</div>"}).join("")||'<div class="mu">None.</div>');return h+"</div>"}
function render(){navr();var r=location.hash.slice(1)||"home",u=me(),h="";
 if(r==="home")h=home();else if(r==="schools")h=schools();else if(r==="login")h=authv(0);else if(r==="register")h=authv(1);else if(r==="regschool")h=regschool();
 else if(r==="apply"&&w&&u)h=wiz();else if(r==="dash"&&u)h=u.role==="super"?adash():u.role==="school"?sdash():pdash();else h=home();
 $("app").innerHTML=h}
function unavailable(){$("nav").innerHTML='<span class="logo">School<b>Gate</b> SA</span>';$("app").innerHTML='<div class="w"><div class="c"><h1>Service temporarily unavailable</h1><p>The application service is not connected, so SchoolGate cannot accept applications right now. Please try again later.</p></div></div>'}
function go(r){if(location.hash==="#"+r)render();else location.hash=r}
window.onhashchange=render;
// ---------- actions (all data goes through the MySQL-backed API) ----------
function cur(){return db.apps.filter(function(x){return x.id===openApp})[0]}
async function refresh(){await load();render()}
function er(m){if($("er"))$("er").textContent=m}
async function saveMarks(m){await api("/applications/"+openApp+"/marks",{method:"PUT",body:{marks:m}});await refresh()}
async function persist(submit){
 var d=await api("/applications",{method:"POST",body:{id:w.id,schoolId:w.schoolId,grade:w.grade,stream:w.stream,student:w.student,guardian:w.guardian}});w.id=String(d.id);
 var ks=Object.keys(w._files||{});for(var i=0;i<ks.length;i++){var fd=new FormData();fd.append("kind",ks[i]);fd.append("file",w._files[ks[i]]);await api("/applications/"+d.id+"/documents",{method:"POST",body:fd})}
 w._files={};
 if(submit){var r=await api("/applications/"+d.id+"/submit",{method:"POST"});toast("Submitted. Reference "+r.ref);openApp=String(d.id);w=null;await load();go("dash");render()}
 else{await load();var a=db.apps.filter(function(x){return x.id===w.id})[0];if(a)w.docs=a.docs;toast("Draft saved");render()}}
async function handle(t){var a=t.dataset.a,id=t.dataset.id,u=me();
 if(a==="go")go(id);
 else if(a==="out"){setTok(null);await load();go("home")}
 else if(a==="filter"){F.q=v("fq");F.p=v("fp");F.g=v("fg");render()}
 else if(a==="reg"){var d=await api("/auth/register",{method:"POST",body:{name:v("n"),email:v("e"),password:v("p"),consent:$("c").checked}});setTok(d.token);await load();go("schools");render()}
 else if(a==="login"){var d2=await api("/auth/login",{method:"POST",body:{email:v("e"),password:v("p")}});setTok(d2.token);await load();go("dash");render()}
 else if(a==="regs"){await api("/schools/register",{method:"POST",body:{name:v("n"),emis:v("m"),prov:v("pv"),dist:v("d"),type:v("ty"),rep:v("rn"),email:v("e"),password:v("p")}});toast("Submitted. Log in to configure while you wait for approval.");go("login")}
 else if(a==="apply"){if(!u||u.role!=="parent"){toast("Log in or create a parent account first.");return go("login")}
  w={id:null,schoolId:id,grade:sch(id).grades[0],stream:"",student:{name:"",dob:"",id:"",gender:"",addr:"",prev:"",cur:"7"},guardian:{name:u.name,phone:"",email:u.email,rel:"Mother"},docs:[],_files:{}};step=1;go("apply");render()}
 else if(a==="resume"){w=JSON.parse(JSON.stringify(db.apps.filter(function(x){return x.id===id})[0]));w._files={};step=1;go("apply");render()}
 else if(a==="prev"){collect();step=Math.max(1,step-1);render()}
 else if(a==="next"){var m=collect();if(m)return er(m);if(step<8){step++;render();return}await persist(true)}
 else if(a==="draft"){var m2=collect();if(m2)return er(m2);await persist(false)}
 else if(a==="view"){openApp=id;render()}
 else if(a==="accept"){await api("/applications/"+id+"/accept",{method:"POST"});await refresh()}
 else if(a==="stab"){sdt=id;openApp=null;render()}
 else if(a==="afilter"){appSearch=v("aq");appFilter=v("af");render()}
 else if(a==="review"){openApp=id;render()}
 else if(a==="closepreview"){closePreview()}
 else if(a==="viewdoc"){var rv=await fetch(apiUrl("/documents/"+id+"/download"),{headers:{Authorization:"Bearer "+TOKEN}});if(!rv.ok)throw new Error("Preview not allowed");var bv=await rv.blob(),uv=URL.createObjectURL(bv);showPreview(uv,t.dataset.n||"Document",rv.headers.get("Content-Type")||bv.type)}
 else if(a==="dl"){var r=await fetch(apiUrl("/documents/"+id+"/download"),{headers:{Authorization:"Bearer "+TOKEN}});if(!r.ok)throw new Error("Download not allowed");var b=await r.blob(),l=document.createElement("a"),ud=URL.createObjectURL(b);l.href=ud;l.download=t.dataset.n||"document";l.click();setTimeout(function(){URL.revokeObjectURL(ud)},60000)}
 else if(a==="doc"){await api("/applications/"+openApp+"/doc-status",{method:"POST",body:{docId:id,status:t.dataset.s}});await refresh()}
 else if(a==="addmk"){var p=cur(),mk=+v("mm");if(!p||!v("ms")||isNaN(mk)||mk<0||mk>100||!$("mm").value)return toast("Enter a subject and a mark from 0 to 100.");await saveMarks(p.marks.concat([{s:v("ms"),m:mk}]))}
 else if(a==="delmk"){var p2=cur();await saveMarks(p2.marks.filter(function(x,i){return i!==+id}))}
 else if(a==="comment"){if(!v("cm"))return;await api("/applications/"+openApp+"/comment",{method:"POST",body:{text:v("cm")}});await refresh()}
 else if(a==="decide"){await api("/applications/"+openApp+"/decide",{method:"POST",body:{status:t.dataset.s,reason:v("rs")}});await refresh()}
 else if(a==="saveset"){var subs={},ok=1;v("rsu").split(",").forEach(function(x){if(!x.trim())return;var q=x.split(":");if(q.length!==2||isNaN(+q[1]))ok=0;else subs[q[0].trim()]=+q[1]});if(!ok)return toast("Use the format Subject:mark, separated by commas.");
  var gr=[].slice.call(document.querySelectorAll(".rg:checked")).map(function(c){return+c.value});if(!gr.length)return toast("Select at least one grade.");
  await api("/school/settings",{method:"PUT",body:{minAvg:+v("ra"),subs:subs,cap:+v("rc"),open:v("ro"),close:v("rcl"),grades:gr,ann:v("ran")}});toast("Saved as a new rules version");await refresh()}
 else if(a==="sstat"){await api("/admin/schools/"+id+"/status",{method:"POST",body:{status:t.dataset.s}});await refresh()}}
document.addEventListener("click",function(ev){var t=ev.target.closest("[data-a]");if(t){handle(t).catch(function(e){toast(e.message);er(e.message)});return}if(ev.target&&ev.target.id==="docPreview")closePreview()});
document.addEventListener("keydown",function(ev){if(ev.key==="Escape")closePreview()});
document.addEventListener("change",function(ev){var t=ev.target;
 if(t.dataset&&t.dataset.mk!==undefined){var a=cur(),n=+t.value;if(!a||isNaN(n)||n<0||n>100)return toast("Marks must be 0 to 100.");var m=a.marks.map(function(x){return{s:x.s,m:x.m}});m[+t.dataset.mk].m=n;saveMarks(m).catch(function(e){toast(e.message)});return}
 if(t.type!=="file"||!t.files[0])return;var f=t.files[0];
 if(!/\.(pdf|jpe?g|png)$/i.test(f.name)||f.size>5*1048576){t.value="";return toast("Only PDF, JPG or PNG up to 5 MB.")}
 if(t.dataset.rep!==undefined){var fd=new FormData();fd.append("kind",t.dataset.rep);fd.append("file",f);api("/applications/"+openApp+"/documents",{method:"POST",body:fd}).then(function(){toast("Replacement uploaded");return refresh()}).catch(function(e){toast(e.message)});return}
 var k=t.dataset.k;w.docs=w.docs.filter(function(d){return d.kind!==k});w.docs.push({kind:k,name:f.name,status:"Pending verification"});w._files[k]=f;render()});
load().then(render).catch(function(e){console.error("Initial application data load failed:",e);unavailable()});
