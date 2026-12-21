import { registerAs } from '@nestjs/config';

export const isGoogleConfigured = () =>
  !!(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
    process.env.GOOGLE_SECRET?.trim() &&
    process.env.GOOGLE_CALLBACK_URL?.trim()
  );

export default registerAs('googleOAuth', () => ({
  clientID: process.env.GOOGLE_CLIENT_ID?.trim(),
  clientSecret: process.env.GOOGLE_SECRET?.trim(),
  callbackURL: process.env.GOOGLE_CALLBACK_URL?.trim(),
}));
