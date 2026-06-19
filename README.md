# Song_Change_Detector

A browser-based prototype that follows the flow in the sketch:

1. Press play.
2. Capture external audio from a browser tab/system audio or microphone.
3. Estimate BPM from detected audio peaks.
4. Compare the live BPM against the current baseline.
5. Notify and play an alert sound when the BPM changes past the selected threshold.
6. Keep listening and reset the baseline to the new BPM after each alert.

## Run

Open `index.html` in a modern browser, or serve the folder locally:

```sh
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

For browser tab or system audio, choose the tab/window and enable audio sharing when your browser prompts you. Microphone mode is useful for quick testing from speakers.
