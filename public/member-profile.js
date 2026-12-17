export function memberPhoto(node, name, photoUrl) {
  const avatar = node("span", undefined, "member-avatar");
  avatar.setAttribute("aria-hidden", "true");
  avatar.append(node("span", Array.from((name || "").trim())[0]?.toUpperCase() || "•"));
  if (photoUrl && /^(?:https:\/\/|data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$)/i.test(photoUrl)) {
    const image = node("img");
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.loading = "lazy";
    image.onerror = () => image.remove();
    image.src = photoUrl;
    avatar.append(image);
  }
  return avatar;
}

export function memberPath(username) {
  return "#network/member/" + encodeURIComponent(username);
}

export function matchesMember(person, search) {
  const term = search.trim().toLowerCase();
  return !term || [person.display_name, person.username && "@" + person.username, person.target,
    ...(person.via || []), ...(person.sources || []).map(source => source.email)]
    .some(value => value?.toLowerCase().includes(term));
}

export function memberLink(node, person, note) {
  const link = node("a", undefined, "member-link");
  link.href = memberPath(person.username);
  const label = node("span");
  label.append(node("strong", person.display_name), node("span", note, "muted member-note"));
  link.append(memberPhoto(node, person.display_name, person.photo_url), label);
  return link;
}
