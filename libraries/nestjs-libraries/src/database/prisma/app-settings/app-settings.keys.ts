// Jboltle fork: the environment variables that can be set from
// Settings > App Keys. Only names on this list are accepted, so the page
// can never override infrastructure settings such as DATABASE_URL.

export interface AppKeyField {
  key: string;
  label: string;
  secret: boolean;
}

export interface AppKeyGroup {
  platform: string;
  docs?: string;
  fields: AppKeyField[];
}

const id = (key: string, label = 'Client ID'): AppKeyField => ({
  key,
  label,
  secret: false,
});
const secret = (key: string, label = 'Client Secret'): AppKeyField => ({
  key,
  label,
  secret: true,
});

export const appKeyGroups: AppKeyGroup[] = [
  {
    platform: 'X (Twitter)',
    docs: 'https://docs.postiz.com/providers/x',
    fields: [
      id('X_API_KEY', 'API Key'),
      secret('X_API_SECRET', 'API Secret'),
      id('X_CLIENT_ID'),
      secret('X_CLIENT_SECRET'),
    ],
  },
  {
    platform: 'LinkedIn',
    docs: 'https://docs.postiz.com/providers/linkedin',
    fields: [id('LINKEDIN_CLIENT_ID'), secret('LINKEDIN_CLIENT_SECRET')],
  },
  {
    platform: 'Facebook',
    docs: 'https://docs.postiz.com/providers/facebook',
    fields: [
      id('FACEBOOK_APP_ID', 'App ID'),
      secret('FACEBOOK_APP_SECRET', 'App Secret'),
    ],
  },
  {
    platform: 'Instagram (standalone)',
    docs: 'https://docs.postiz.com/providers/instagram',
    fields: [
      id('INSTAGRAM_APP_ID', 'App ID'),
      secret('INSTAGRAM_APP_SECRET', 'App Secret'),
    ],
  },
  {
    platform: 'Threads',
    docs: 'https://docs.postiz.com/providers/threads',
    fields: [
      id('THREADS_APP_ID', 'App ID'),
      secret('THREADS_APP_SECRET', 'App Secret'),
    ],
  },
  {
    platform: 'TikTok',
    docs: 'https://docs.postiz.com/providers/tiktok',
    fields: [id('TIKTOK_CLIENT_ID', 'Client Key'), secret('TIKTOK_CLIENT_SECRET')],
  },
  {
    platform: 'TikTok Business',
    fields: [
      id('TIKTOK_BUSINESS_CLIENT_ID', 'App ID'),
      secret('TIKTOK_BUSINESS_CLIENT_SECRET', 'App Secret'),
    ],
  },
  {
    platform: 'YouTube',
    docs: 'https://docs.postiz.com/providers/youtube',
    fields: [id('YOUTUBE_CLIENT_ID'), secret('YOUTUBE_CLIENT_SECRET')],
  },
  {
    platform: 'Google My Business',
    fields: [id('GOOGLE_GMB_CLIENT_ID'), secret('GOOGLE_GMB_CLIENT_SECRET')],
  },
  {
    platform: 'Pinterest',
    fields: [id('PINTEREST_CLIENT_ID', 'App ID'), secret('PINTEREST_CLIENT_SECRET', 'App Secret')],
  },
  {
    platform: 'Reddit',
    fields: [id('REDDIT_CLIENT_ID'), secret('REDDIT_CLIENT_SECRET')],
  },
  {
    platform: 'Discord',
    fields: [
      id('DISCORD_CLIENT_ID'),
      secret('DISCORD_CLIENT_SECRET'),
      secret('DISCORD_BOT_TOKEN_ID', 'Bot Token'),
    ],
  },
  {
    platform: 'Slack',
    fields: [id('SLACK_ID', 'Client ID'), secret('SLACK_SECRET', 'Client Secret')],
  },
  {
    platform: 'Telegram',
    fields: [secret('TELEGRAM_TOKEN', 'Bot Token')],
  },
  {
    platform: 'Mastodon',
    fields: [
      id('MASTODON_URL', 'Instance URL'),
      id('MASTODON_CLIENT_ID'),
      secret('MASTODON_CLIENT_SECRET'),
    ],
  },
  {
    platform: 'Twitch',
    fields: [id('TWITCH_CLIENT_ID'), secret('TWITCH_CLIENT_SECRET')],
  },
  {
    platform: 'Kick',
    fields: [id('KICK_CLIENT_ID'), secret('KICK_SECRET', 'Client Secret')],
  },
  {
    platform: 'Tumblr',
    fields: [id('TUMBLR_CLIENT_ID', 'Consumer Key'), secret('TUMBLR_CLIENT_SECRET', 'Consumer Secret')],
  },
  {
    platform: 'Dribbble',
    fields: [id('DRIBBBLE_CLIENT_ID'), secret('DRIBBBLE_CLIENT_SECRET')],
  },
  {
    platform: 'VK',
    fields: [id('VK_ID', 'App ID')],
  },
  {
    platform: 'Warpcast (Neynar)',
    fields: [
      id('NEYNAR_CLIENT_ID'),
      secret('NEYNAR_SECRET_KEY', 'Secret Key'),
    ],
  },
  {
    platform: 'AI features',
    fields: [secret('OPENAI_API_KEY', 'OpenAI API Key')],
  },
];

export const allowedAppKeys = new Set(
  appKeyGroups.flatMap((g) => g.fields.map((f) => f.key))
);
