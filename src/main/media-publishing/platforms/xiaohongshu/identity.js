function profile(read) {
  return read('/api/galaxy/user/info', (profile) => {
    if (profile.code !== 0 || !profile.data?.userId)
      return location.pathname.includes('login') ? 'expired' : null
    const { userId, userName, userAvatar } = profile.data
    return { identity: userId, name: userName, avatarUrl: userAvatar }
  })
}
