// Route table (Nico). auth: 'none' | 'user' | 'business' | 'super_admin'. See docs/architecture-plan.md section 3.
// The client check is UX only. RLS and the function guard enforce access.
export const routes = [
  { path: '/', title: 'Browse materials', auth: 'none', load: () => import('./pages/browse.js') },
  { path: '/listing/:id', title: 'Listing', auth: 'none', load: () => import('./pages/listing.js') },
  { path: '/sell', title: 'List a material', auth: 'business', signInReason: 'Sign in to list a material', load: () => import('./pages/sell.js') },
  { path: '/sell/:id', title: 'Edit listing', auth: 'business', signInReason: 'Sign in to list a material', load: () => import('./pages/sell.js') },
  { path: '/my-listings', title: 'My listings', auth: 'business', signInReason: 'Sign in to see your listings', load: () => import('./pages/my-listings.js') },
  { path: '/needs', title: 'Needs', auth: 'business', signInReason: 'Sign in to post a need', load: () => import('./pages/needs.js') },
  { path: '/needs/:id', title: 'Matches', auth: 'business', signInReason: 'Sign in to see matches', load: () => import('./pages/need-matches.js') },
  { path: '/messages', title: 'Messages', auth: 'business', signInReason: 'Sign in to read your messages', load: () => import('./pages/messages.js') },
  { path: '/messages/:id', title: 'Conversation', auth: 'business', signInReason: 'Sign in to read your messages', load: () => import('./pages/conversation.js') },
  { path: '/account', title: 'Account', auth: 'user', signInReason: 'Sign in to Circlo', load: () => import('./pages/account.js') },
  { path: '/business', title: 'Your business', auth: 'user', signInReason: 'Sign in to Circlo', load: () => import('./pages/business.js') },
  { path: '/review', title: 'Review queue', auth: 'super_admin', signInReason: 'Sign in to Circlo', load: () => import('./pages/review.js') },
  { path: '/agents', title: 'Agents', auth: 'super_admin', signInReason: 'Sign in to Circlo', load: () => import('./pages/agents.js') },
  { path: '/how-it-works', title: 'How it works', auth: 'none', load: () => import('./pages/how-it-works.js') },
  { path: '/resources', title: 'Resources', auth: 'none', load: () => import('./pages/resources.js') },
  { path: '/policy', title: 'Policy', auth: 'none', load: () => import('./pages/policy.js') },
  { path: '/auth/confirm', title: 'Confirm your email', auth: 'none', load: () => import('./pages/auth-confirm.js') },
  { path: '/auth/callback', title: 'Signing you in', auth: 'none', load: () => import('./pages/auth-callback.js') },
  { path: '/auth/update-password', title: 'Choose a new password', auth: 'none', load: () => import('./pages/auth-update-password.js') },
  { path: '*', title: 'Page not found', auth: 'none', load: () => import('./pages/not-found.js') },
];
