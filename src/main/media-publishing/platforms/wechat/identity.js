function profile() {
  const author = window.wx?.commonData?.data ?? window.wx?.commonData
  if (author?.user_name && author.nick_name) {
    let name = author.nick_name
    try {
      name = decodeURIComponent(name)
    } catch {
      name = author.nick_name
    }
    return { identity: author.user_name, name, avatarUrl: author.head_img || author.head_img_url }
  }
  return document.querySelector('.login__type__container,.login_box,.login_panel,#js_login_box')
    ? 'expired'
    : null
}
