export const AVATAR_CATEGORIES = [{id:"all",label:"All"}, {id:"sky",label:"Sky"}];
export const AVATARS = ["Dawn","Noon","Dusk","Night"].map((name,i)=>({id:"sky"+i,name,label:name,category:"sky",color:["#cb683f","#218478","#7559a4","#294877"][i]}));
export function getAvatarById(id){ return AVATARS.find(a=>a.id===id)||AVATARS[0]; }
export function renderAvatarSvg(id){
 const a=getAvatarById(id);
 return '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg"><circle cx="40" cy="40" r="40" fill="'+a.color+'"/><circle cx="40" cy="32" r="14" fill="#fff2ac"/><path d="M9 53 Q36 34 71 53 Q40 75 9 53" fill="#172541"/></svg>';
}

for (const avatar of AVATARS) {
  avatar.iconSvg = renderAvatarSvg(avatar.id);
  avatar.title = "Horizon";
  avatar.tagline = "Watch the changing sky.";
  avatar.badge = "Sky";
}
