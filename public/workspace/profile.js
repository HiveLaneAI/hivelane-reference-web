import { el, link, button, status } from "./directory.js";
import { action, avatar, input, promptForm } from "./preferences.js";

async function crop(file, save) {
  if (!file) return;
  if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 10000000)
    throw new Error("Choose a JPEG, PNG or WebP image up to 10 MB.");
  const image = await createImageBitmap(file);
  const canvas = Object.assign(el("canvas"), { width:192, height:192, ariaLabel:"Cropped photo" });
  const ctx = canvas.getContext("2d");
  const slider = (label, min, max, value) => input(label, label, {type:"range", min,max,value,required:false});
  const sliders = [slider("Zoom",100,400,100),slider("Horizontal",0,100,50),slider("Vertical",0,100,50)];
  const [z,x,y] = sliders.map(field => field.querySelector("input"));
  function render() {
    const edge = Math.min(image.width,image.height)*100/z.valueAsNumber;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0,0,192,192);
    ctx.drawImage(image,(image.width-edge)*x.valueAsNumber/100,(image.height-edge)*y.valueAsNumber/100,edge,edge,0,0,192,192);
  }
  for (const ctrl of [x,y,z]) ctrl.oninput = render;
  render();
  const dialog = promptForm("Adjust photo", [canvas,...sliders], "Use photo", () => {
    for (const quality of [0.86,0.7,0.55]) {
      const image = canvas.toDataURL("image/jpeg",quality);
      if (image.length <= 46000) return () => save(image);
    }
    throw new Error("Choose a less detailed image.");
  });
  dialog.addEventListener("close", () => image.close(), {once:true});
}

async function preview(p, account, api) {
  const audience = el("select");
  audience.ariaLabel = "View as";
  ["Friend","Friend of a friend","Another member"].forEach(name => audience.append(el("option","",name)));
  const info = el("div", "profile-preview");
  const allowed = level => audience.selectedIndex < ({private:0,friends:1,extended:2,members:3}[level] || 0);
  const dialog = promptForm("View as", [audience,info,el("p","","This preview uses your current form and privacy settings.")]);
  info.append(status("Loading…"));
  try {
    const {friends} = await api("/account/network/members/" + encodeURIComponent(account.username) + "/friends");
    audience.onchange = () => {
      info.replaceChildren(avatar(p), el("h2","",p.display_name),el("small","","@" + account.username),
        el("p","",allowed(account.profile_audience) ? p.bio || "No introduction yet." : "Introduction hidden"),
        el("strong","","Friends"), el("p","",allowed(account.friends_audience) ?
          friends.map(f => f.display_name).join(", ") || "No visible friends." : "Friends list hidden"));
    };
    if (dialog.open) audience.onchange();
  } catch (error) { info.replaceChildren(status(error.message)); }
}

export function profile(initial, a, api, update) {
  const note = status();
  const name = input("display_name", "Display name", {maxLength:72, value:initial.display_name || a.username});
  const bio = Object.assign(el("textarea"), {name:"bio",rows:4,maxLength:320,value:initial.bio || "",
    placeholder:"What are you working on? What can people ask you about?"});
  const count = el("small","profile-count");
  const pick = Object.assign(el("input"), {type:"file",hidden:true,accept:"image/jpeg,image/png,image/webp"});
  const badge = el("div","profile-badge");
  const palette = el("div","profile-tones");
  const remove = action("Use initials", () => { draft.photo_url = ""; render(); });
  const save = Object.assign(el("button", "primary","Save changes"),{type:"submit"});
  const reset = button("Discard","secondary", () => { draft = {...initial}; fill(); note.textContent = ""; });
  const controls = el("div", "profile-actions",note,reset,save);
  const inputName = name.querySelector("input");
  let draft = {...initial};
  const form = el("form","panel profile-editor",
    el("div","profile-picture", badge,el("div","fill",el("strong","","Profile picture"),palette),
      pick,action("Upload photo",()=>pick.click()), remove),
    name,el("label","preference-field","Introduction",bio,count),controls);
  function render() {
    draft.display_name = inputName.value;
    draft.bio = bio.value;
    count.textContent = bio.value.length + " / 320";
    badge.replaceChildren(avatar(draft));
    remove.hidden = !draft.photo_url;
    palette.hidden = !!draft.photo_url;
    for (const item of palette.children) item.setAttribute("aria-pressed", String(item.dataset.tone === (draft.tone || "sage")));
    const dirty = ["display_name","bio","photo_url","tone"].some(key => (draft[key] || "") !== (initial[key] || ""));
    form.dataset.dirty = String(dirty);
    reset.disabled = !dirty;
    save.disabled = !dirty || !inputName.value.trim();
  }
  function fill() {
    inputName.value = draft.display_name || a.username;
    bio.value = draft.bio || "";
    render();
  }
  for (const tone of ["sage","amber","sky","iris","rose"]) {
    const choice = button("", "myavatar20", () => { draft.tone = tone; render(); });
    choice.dataset.tone = tone;
    choice.setAttribute("aria-label",tone);
    palette.append(choice);
  }
  form.oninput = () => { render(); note.textContent = ""; };
  pick.onchange = async () => {
    try { await crop(pick.files[0], photo => { draft.photo_url = photo; render(); }); }
    catch (error) { note.textContent = error.message; }
    finally { pick.value = ""; }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (save.disabled) return;
    const data = {display_name: draft.display_name.trim(), bio:draft.bio, tone:draft.tone || "sage"};
    if (draft.photo_url !== initial.photo_url) {
      if (draft.photo_url) data.avatar = draft.photo_url;
      else data.photo_action = "remove";
    }
    for (const field of form.elements) field.disabled = true;
    try {
      initial = await api("/account/profile","PUT",data) || {...draft};
      draft = {...initial};
      update(initial);
      note.textContent = "Changes saved.";
      fill();
    } catch (error) { note.textContent = error.message; }
    finally {
      for (const field of form.elements) field.disabled = false;
      render();
    }
  };
  fill();
  return [
    el("div","profile-person",el("div","fill",el("h2","","Your profile"),el("p","","People see this name and picture on your requests.")),
      action("View as",()=>preview({...draft},a,api))),
    form,
    el("div","profile-foot",link("#settings/privacy","text-link","Who can see my profile?"),
      link("#settings/imports","text-link","Profile links and imports")),
  ];
}
