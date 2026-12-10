# Connect your YouTube channel (about 10 minutes, once)

You make your own free Google app, so nobody else ever holds your channel's key. Since **2 November 2026** an app like
this can publish public videos without Google reviewing it
([API revision history](https://developers.google.com/youtube/v3/revision_history)). Older guides that say uploads get
locked to private are out of date.

1. **Make a project.** <https://console.cloud.google.com/projectcreate>. Any name.
2. **Turn on two APIs** in that project:
   [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and
   [YouTube Analytics API](https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com).
3. **Set up the consent screen:** <https://console.cloud.google.com/auth/overview>. Choose **External**. On the
   **Branding** page add your home page, privacy policy and domain, and leave the logo empty (a logo needs a review).
4. **Publish the app:** on the **Audience** page press **Publish app**. Don't skip this. While the status is "Testing",
   Google ends your login after 7 days and the daily job stops.
5. **Make the key:** <https://console.cloud.google.com/auth/clients>, **Create client**, type **Desktop app**. Download the
   JSON and save it as `~/.config/youtube-automation/oauth-client.json`, then `chmod 600` it.
6. **Connect:**

   ```bash
   yta auth
   ```

   Open the link and sign in with the account that owns the channel. Google warns that the app isn't verified: that's
   your own app, so choose **Advanced**, then **Go to … (unsafe)**. Tick every box. The login is stored in
   `~/.config/youtube-automation/credentials.json`, readable only by you.
7. Copy the channel ID it prints into `channel.json` as `"channelId"`. From then on it refuses to post anywhere else.

On a server without a browser, open a tunnel to the port in the link (`ssh -L PORT:127.0.0.1:PORT server`) or run
`yta auth` on your laptop and copy the two files over. For GitHub Actions, put the values from those two files in the
repository's secrets.

**Custom thumbnails** need a phone-verified channel: <https://www.youtube.com/verify>.

**To undo all of it:** <https://myaccount.google.com/permissions>, remove your app.

## Limits

**New channels can only upload a few videos a day** (ours was stopped after 10 in 24 hours). It lifts by itself, and the
job tries again on its next run. The normal schedule never gets near it.

A new project gets 100 uploads a day, and 10,000 units for everything else. One posted video uses about 1 upload plus
500 to 600 units (captions, thumbnail, playlist). See
[quota costs](https://developers.google.com/youtube/v3/determine_quota_cost).
