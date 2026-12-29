This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

The **Additional-options generator** link opens the separately maintained generator
with its own room and finish controls. It uses its own generation endpoint; its
settings and results are separate from the main generator and Redesign My Photo.

## Redesign My Photo

Set `OPENAI_API_KEY` in `.env.local`, then open **Redesign My Photo** on the home page.
Upload a JPG or PNG (up to 10 MB), type or choose a design style, add optional notes,
and select **Redesign my photo**. Each request creates one redesign. Compare the original with the result and download
the redesign as a PNG. The photo and notes are sent to OpenAI for processing.
The model is instructed to preserve the room's layout, openings and viewpoint, but
its output may still differ from the original; review it before presenting it to clients.

Choose a room type and finish options, or enter custom finish descriptions. Check
**Keep as is** to ask the model not to change an item; these choices take priority
over the style, inspiration photo, and **Anything else** instructions. An optional
JPG or PNG inspiration photo guides the look, not the room layout. After generating,
use **Tweak this** to edit the latest redesign; a tweak can explicitly change a
previously preserved finish. Each tweak creates a new single image, and the original
remains beside it. Both photos and the instructions are sent to OpenAI.

Save named presets to reuse room, style, finish and text choices in the same browser.
Presets are stored locally, not synced, and do not include either photo or a generated
image. Deleting browser storage removes them.

Use the microphone beside **Anything else** or **Tweak this** to dictate text.
Allow microphone access, speak, and press the button again to stop; recordings stop
automatically after two minutes. Audio is sent to OpenAI for transcription using
`gpt-4o-mini-transcribe` and may incur API charges. Review and edit the appended
text before generating. Microphone access requires a supported browser and HTTPS
or localhost; closing the redesign panel cancels an active recording.

After generating a redesign, use **Mark Up** to paint editable areas, then place
numbered pins inside the paint and write or dictate a note for each one. The brush
size, eraser, undo and clear controls let you refine the selection. **Apply changes**
sends the current redesign, a mask and the pin notes to OpenAI, shows before and
after, and makes the result available for another round. Unpainted pixels are
copied from the previous image exactly; the model may interpret the painted area
and notes imperfectly. The app requests high quality and, when supported, high
input fidelity. Image-edit requests can incur API charges.

Redesigns use `gpt-image-1` where available. If OpenAI reports that model does
not exist for image edits, the app retries with `gpt-image-2` and displays the
model used; pricing can differ. Other failures are not retried with another model.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

### Recovering large batches

The Batch Manager lists OpenAI batches from `output/batches/*/batch.json`. A polling or download error does not resubmit the original generation. Temporary connection failures retry after 5, 10, 20, 40 and 60 seconds; after that, use **Resume / retrieve** on the existing batch. **Pause monitoring** stops the local polling loop without cancelling the remote batch. After restarting the app, the same batch appears in history. Saved results can be viewed without calling OpenAI.

For a terminal batch with missing images, retrieve its available results first. **Retry missing** asks before creating a new, potentially billable batch with only the missing original requests; it needs the original input file to remain available from OpenAI. The retry is a separate batch and does not overwrite the original. An uncertain retry submission is blocked from automatic resubmission to avoid duplicate charges; check the OpenAI dashboard before proceeding. No generation request itself is automatically retried by the recovery workflow.

Run `npm run test:batch-recovery` for recovery and manifest unit tests.
