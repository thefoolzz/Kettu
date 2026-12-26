function profile(read) {
  return read('/web/api/media/user/info/', (profile) => {
    if (profile.status_code !== 0) return null
    if (!profile.user) return 'expired'
    const { sec_uid, nickname, avatar_thumb, avatar_medium } = profile.user
    return {
      identity: sec_uid,
      name: nickname,
      avatarUrl: avatar_thumb?.url_list?.[0] || avatar_medium?.url_list?.[0],
    }
  })
}
