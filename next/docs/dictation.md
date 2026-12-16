# Dictation in Grading Studio

The app uses the browser's speech recognizer. It does not open another audio stream, send words to a service, or install a model. Browser recognition itself may use a server. Treat ordinary dictation as potentially networked unless the browser confirms local processing.

## What to expect

Press the mic, speak and press Stop. Each confirmed phrase enters the same editor as typing, with the same save timing. For a margin or Word comment, choose Done as usual. The text beside the mic is provisional. When the browser ends listening, the button returns to Dictate. The app never starts another session on its own.

In English, try “good start comma i like the opening full stop what changed question mark”. The intended result is “Good start, I like the opening. What changed?” Say “literal comma” to keep the word “comma”. English also understands period, exclamation mark, colon, semicolon, new line, new paragraph, open and close quote, and open and close bracket. A reported pause of at least 1.8 seconds can separate thoughts when the next phrase clearly starts another instruction, such as “now add”. At Stop, a direct English question can get a question mark. A final result alone does not mean the sentence is over. Names, pauses and punctuation words can be ambiguous. Check the result.

The box's explicit language takes priority, then the selected locale. Switching keyboard languages does not tell a web recognizer which language the speaker used. Keyboard dictation follows the usual typing path, without the app running a second formatting pass. On iPhone, the [keyboard microphone](https://support.apple.com/guide/iphone/dictate-text-iph2c0651d2/ios) supports automatic punctuation in supported languages. It can be more reliable than repeated web recognition sessions in an installed web app. [WebKit issue 321436](https://bugs.webkit.org/show_bug.cgi?id=321436) includes field reports of the first session working but later attempts hanging. The [WebKit recognizer](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/speech/cocoa/WebSpeechRecognizerTask.mm) requests on-device recognition when the system supports it. Sites cannot force that behavior through the current WebKit interface.

## Optional browser downloads for a future release

Chrome can recognize speech locally with its own components. The app checks [availability](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/available_static) at the chosen language and [quality](https://developer.chrome.com/release-notes/150), and prefers an already available local recognizer. Chrome may report a pack as downloadable even when another site has installed it. That answer alone cannot establish what is on the computer. Current Chrome can offer a separate dictation model and a standard pack. The [punctuation option](https://developer.chrome.com/release-notes/151) requests punctuation, without guaranteeing accuracy, casing, exact number formatting or any particular split at pauses.

Chromium's [recognition manager](https://github.com/chromium/chromium/blob/main/content/browser/speech/speech_recognition_manager_impl.cc#L887-L935) passes neither the quality setting nor the automatic punctuation setting to its [network recognizer](https://github.com/chromium/chromium/blob/main/content/browser/speech/network_speech_recognition_engine_impl.cc#L32-L38). Grading Studio therefore requests those options only for local recognition. The default path gets the same local formatting pass. Neither browser promises exact punctuation, number spelling or speech command conventions in the transcript. A single speech result can contain several sentences, and several results may make one sentence.

In a temporary Windows Chrome 158.0.8127.108 profile on localhost, both `en` and `en-US` returned `available` with default processing at both quality levels. With `processLocally: true`, the standard pack returned `downloadable` and dictation quality returned `unavailable`. The defaults were command quality, local processing off and unspoken punctuation off. The dedicated proofreader was absent. This check used neither a microphone nor a download. It cannot establish the language packs or permissions of another profile.

A future offer could ask Chrome to install the standard language pack after an explicit press. It would request assets from Google's component service. No paper, comment or recording is needed for this request. Chrome manages the files in its [component directory](https://github.com/chromium/chromium/blob/main/components/soda/constants.cc) shared by profiles under one user data directory. [Site visibility and permissions](https://github.com/chromium/chromium/blob/main/chrome/browser/speech/on_device_speech_recognition_impl.cc) depend on the site and profile. There is no per-minute app fee. There are download, disk and processing costs. The benefit is local audio processing, including offline use once available. Accuracy can vary.

Windows x64 transfer sizes in decimal MB, checked on 14 December 2026 using Google's Chrome component update metadata for the [standard packs](https://github.com/chromium/chromium/blob/main/components/soda/constants.h) and [shared runtime](https://github.com/chromium/chromium/blob/main/chrome/browser/component_updater/soda_component_installer.cc). Only the metadata was requested. Add 12.1 MB once if the runtime is missing. These are compressed package sizes, which can change with updates. Chrome decides which languages are eligible. These figures do not price the separate higher-quality dictation model.

| Pack | MB |
| --- | ---: |
| English (US) | 202.6 |
| Mandarin (Simplified) | 79.7 |
| Mandarin (Traditional) | 77.6 |
| Spanish | 160.6 |
| French | 214.3 |
| German | 213.8 |
| Brazilian Portuguese | 71.5 |
| Japanese | 173.9 |
| Korean | 56.0 |

## Grammar

The dedicated [Proofreader API](https://developer.chrome.com/docs/ai/proofreader-api/) remains experimental and was absent from the tested Chrome profile. Chrome's [model management guide](https://developer.chrome.com/docs/ai/understand-built-in-model-management) says that even a model availability check can trigger a download shortly after a new profile starts with scam detection enabled. Proofreading may need additional weights. The app makes no such checks and offers no automatic grammar changes. There is no comparable verified web interface for on-device proofreading on iPhone.

An alternative for future consideration is Chrome's [general local text model](https://developer.chrome.com/docs/ai/prompt-api/). A separate availability-only check in a disposable Windows Chrome 158 profile returned `unavailable`. It ran without a GPU or component updates and blocked off-machine traffic. [Automated profiles can differ](https://developer.chrome.com/docs/modern-web-guidance/guides/built-in-ai/language-model) from the teacher's ordinary profile. No model session or prompt was created. It could catch more grammatical errors but can also rewrite feedback, so any proposal would need a strict change filter and explicit review. Chrome distributes the model separately, with variable size and hardware limits. Chrome's [hardware requirements](https://developer.chrome.com/docs/ai/get-started) include 22 GB of free disk space. The transfer size is separate. Chrome selects which variant to distribute. It can cost disk space, processing time and power even without a per-request fee. A remote grammar service would receive potentially sensitive student feedback and is excluded.

## What the automated checks cover

The [feedback table](../test/feedback.test.js) is invented text supplied after recognition. Its cases exercise formatting, including pauses, interruptions, numbers, self-corrections and discussion of punctuation. They do not measure speech recognition accuracy. Where a sentence boundary is ambiguous, say “full stop”. Names and titles keep the recognizer's spelling. Repetitions and changes of mind remain for the teacher to edit.

The overall comment, typed notes, Library fields and lesson slides use the app's own undo steps. The paper and Word popups retain their usual Done and Escape behavior. Word comments update the document through its existing file save when confirmed. In editors with only native browser undo, insertion can use the browser's editing command when the right selection is active. An unfocused field requires a direct range edit, which some browsers omit from their native undo history.

## Real-device checks

Use invented feedback only. In Windows Chrome, iPhone Safari and the installed Home Screen app, compare the app microphone with the keyboard microphone. Try “i see three examples”, pause briefly, then “and two quotes”, pause longer, then “why question mark new paragraph try again”. Record which capitals, digits, punctuation and line breaks appear. Try “a comma splice” and “the period after the war”. Stop and start three times, including after media playback. Deny permission and check the keyboard hint. Try editing in the middle of an existing sentence, switching students, folding the display, locking the phone and reopening the paper. Check both keyboard states, the caret, the Done button, saved text and Undo.
