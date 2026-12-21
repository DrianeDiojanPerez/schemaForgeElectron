# SchemaForge desktop

SchemaForge in an Electron window, with an AI that drafts schemas.

Everything is in this folder. `src/` is the pages and their server code,
`electron/` is the desktop shell. The window loads `app://schemaforge/`, and
Electron hands each request to the page code in its own main process, so no
port is opened. The backend is reached over gRPC and has to be running.

## Install it

Linux only for now.

```
npm install
npm run dist
```

That writes `release/SchemaForge-<version>-x86_64.AppImage`, about 190 MB.
Make it runnable and start it:

```
chmod +x release/SchemaForge-*.AppImage
./release/SchemaForge-*.AppImage
```

To have it in your app launcher, move the file somewhere that stays, such as
`~/Applications`, and open it with a tool like AppImageLauncher or Gear
Lever. The file is the whole app. Deleting it uninstalls it. Your sign-in and
settings stay in `~/.config/SchemaForge`.

The installed app still needs the backend running, and Claude Code installed
if you want the AI.

## Run it from this folder

```
npm install
npm run up
```

`npm run up` starts the backend in Docker, builds the app and opens it. It
expects the backend in `../schemaForgeBackend`. Set `SCHEMAFORGE_BACKEND_DIR`
if it is somewhere else.

| Command             | What it does                                     |
| ------------------- | ------------------------------------------------ |
| `npm run up`        | Backend, then the app                            |
| `npm run backend`   | Backend only                                     |
| `npm start`         | Build and open the app, backend already running  |
| `npm run dist`      | Build the installer                              |
| `npm test`          | Run the tests                                    |
| `npm run typecheck` | Check the types                                  |
| `npm run memory`    | Start hidden, print what each process uses, quit |

## The backend it needs

The app sends text notes with each schema, so it needs a backend that has the
`notes` field on a schema. An older backend does not save them.

`proto/` is a copy of the backend's proto files, and the app reads it when it
starts. When the backend's proto files change, copy them over and write the
types again:

```
cp ../schemaForgeBackend/proto/schemaforge/v1/*.proto proto/
SCHEMAFORGE_PROTO_DIR=./proto npm run proto:types
```

## Settings

Optional, in `~/.config/SchemaForge/config.json`:

```json
{
	"grpcAddress": "127.0.0.1:50051",
	"protoDir": "/home/you/code/schemaForgeElectron/proto",
	"claudeCodeModel": "sonnet"
}
```

`claudeCodeModel` picks the model the AI writes with. Leave it out and the
app uses the model you have set in Claude Code, and failing that whatever
Claude Code picks. The model in use is shown beside the send button.

## The AI

The sparkle button on the bottom bar opens "Ask AI". Say what you are
building and the tables land on the canvas as they are written. It knows what
is already there and adds to it. Ask it to "fix the layout" and it arranges
the tables.

The sliders button in the bar holds two switches, both off to start:

- **Fix the layout** arranges the tables after every change the AI makes.
- **Add notes on the tables** has the AI write a short text box
  above each group of tables it adds or changes.

It runs through Claude Code, so a draft counts against your own Claude plan.
The app starts the `claude` already installed on your machine with the Claude
Agent SDK and never sees the sign-in. To sign in, run `claude` in a terminal
and type `/login`.

Each person uses their own Claude sign-in. The app does not offer a Claude
login and does not share one.

## Text on the canvas

The **T** button on the bottom bar adds a text box. Double-click to edit it,
drag a corner to resize it, and drag the round handle to turn it. Picking one
opens a panel for colour, font, size, alignment, opacity and layers. Text is
saved with the schema.

## Sign in with Google

The button opens Google in your browser. Google sends the answer to the
address in the backend's `GOOGLE_REDIRECT_URI`, which is
`http://localhost:3100/auth/google/callback` in its `.env`, so the app
listens on that port until the answer arrives and for five minutes at most.
Stop anything else on port 3100 first, such as the frontend's `npm run dev`.

## Releases

Pushing a tag that starts with `v` runs `.github/workflows/release.yml`. It
runs the tests, builds the AppImage and attaches it to a GitHub release for
that tag.

```
npm version patch
git push --follow-tags
```

## Not done yet

- Windows and macOS installers.
- Updates. A new version is a new file to download.
