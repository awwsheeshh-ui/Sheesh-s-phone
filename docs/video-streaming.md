# Shytphone Video streaming integration

## Current app client

The Video app is registered in the launcher and provides a library grid and a native HTML5 player. It deliberately assigns a stream URL directly to the video element. It does **not** fetch media into JavaScript, convert media into a Blob, or store video bytes in browser storage.

The client calls the TGCloud endpoint named `video` with:

```js
{ action: "list", offset: 0 }
```

Expected response:

```json
{
  "configured": true,
  "items": [
    {
      "id": 123,
      "title": "Example video",
      "fileName": "example.mp4",
      "mimeType": "video/mp4",
      "fileSize": 2147483648,
      "duration": 3600,
      "width": 1920,
      "height": 1080,
      "date": 1796500000,
      "thumbnailUrl": "https://media.example.com/thumbs/example.jpg",
      "streamUrl": "https://media.example.com/play/short-lived-token"
    }
  ],
  "nextOffset": null
}
```

Only HTTPS stream URLs are accepted by the client.

## Required playback origin

The streaming origin must support:

- `HEAD` and `GET` as needed by the browser.
- Single-byte HTTP Range requests and correct `206 Partial Content` responses.
- `Accept-Ranges: bytes`, `Content-Range`, `Content-Length`, and a correct media `Content-Type`.
- Authenticated, short-lived playback URLs or an equivalent authorization mechanism.
- CORS for the Shytphone Mini App origin.
- Direct streaming of the original object body; do not buffer the entire object in a Worker or endpoint.

For the proposed Cloudflare implementation, store original video objects in R2 and use a Cloudflare Worker with an R2 bucket binding. Pass the incoming Range header to `bucket.get(key, { range: request.headers })`, then return the R2 object body with the appropriate partial-content headers. Do not transcode or remux originals in the playback path.

## Important deployment status

This change adds the Shytphone Video app interface and progressive-playback client only. The TGCloud `video` endpoint, R2 bucket, Worker, upload flow, thumbnail generation, and metadata table are not provisioned by this repository change. Until those are configured, the Video app reports that streaming storage is not connected. Existing Gallery and Music storage are not modified.
