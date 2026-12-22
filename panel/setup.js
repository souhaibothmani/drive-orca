// The set-up text: the steps by hand, and a prompt to paste into Claude in Chrome (the browser
// extension), which does the Google Cloud steps and hands back the client ID and secret.
// Pure text, no DOM: test/logic.test.mjs checks what the worker relies on.

export const CONSOLE_URL = 'https://console.cloud.google.com/'
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive'
const HOME_URL = 'https://github.com/souhaibothmani/drive-orca'
const PRIVACY_URL = 'https://github.com/souhaibothmani/drive-orca#privacy'

/** The steps by hand, in order, from nothing: a Google account is all it needs. */
export const STEPS = [
  'Apri la Google Cloud Console (console.cloud.google.com) con il tuo account Google. Se è la prima volta, accetta i termini.',
  'In alto, Seleziona progetto, Nuovo progetto: nome "Orca Drive", Crea. Poi selezionalo.',
  'API e servizi, Libreria: cerca "Google Drive API" e clicca Abilita.',
  'Google Auth Platform, Inizia: nome app "Orca Drive"; come email di assistenza e di contatto dello sviluppatore metti la tua; tipo utente "Esterno" (con un account Google Workspace, se Esterno non si può, "Interno"); accetta le norme sui dati utente, Crea.',
  'Branding: home page ' + HOME_URL + ', privacy ' + PRIVACY_URL + '. Se lo chiede, aggiungi github.com ai domini autorizzati. Salva.',
  'Accesso ai dati: Aggiungi o rimuovi ambiti, "Aggiungi manualmente": ' + DRIVE_SCOPE + '. Aggiorna, poi Salva.',
  'Pubblico: "Pubblica app" e conferma, così lo stato è "In produzione" (in "Test" Google toglie l\'accesso dopo 7 giorni). Non serve la verifica.',
  'Client, Crea client: tipo "App desktop", nome "Orca Drive", Crea. Copia subito ID client e client secret: Google mostra il secret solo adesso.',
  'Incollali qui sotto, Salva, poi Aggiungi account Google.'
]

/** A prompt to paste into Claude in Chrome: it does every console step from nothing and gives back the two values. */
export function claudePrompt() {
  return [
    'Set up, from scratch, a Google OAuth client for "Orca Drive", a Google Drive panel I run on my own computer (an Orca plugin). I am signed in to Google in this browser. Assume nothing exists yet.',
    '',
    'Steps, in https://console.cloud.google.com:',
    '1. If the console asks me to accept the terms of service (first time), stop and ask me to accept them.',
    '2. Create a project named "Orca Drive" (project picker at the top → New project → Create) and select it. If a project with that name already exists, select it instead of making a second one.',
    '3. APIs & Services → Library: search "Google Drive API" and enable it.',
    '4. Google Auth Platform → Get started (a short wizard):',
    '   - App name: Orca Drive; user support email: my own address (pick it from the list).',
    '   - Audience: user type "External". If my account is a Google Workspace account and External is not allowed, choose "Internal".',
    '   - Contact information: my own address.',
    '   - Finish: if it asks me to agree to the Google API Services User Data Policy, ask me first, then Create.',
    '5. Branding (after the wizard):',
    `   - Application home page: ${HOME_URL}`,
    `   - Application privacy policy link: ${PRIVACY_URL}`,
    '   - If it asks, add github.com to Authorized domains. Save.',
    `6. Data Access → Add or remove scopes: add ${DRIVE_SCOPE} (paste it in "Manually add scopes"). Update, then Save.`,
    '7. Audience: if the user type is External, click "Publish app" and confirm, so the publishing status is "In production" (in "Testing" Google ends the access after 7 days). Do not start a verification, and do not submit anything for review.',
    '8. Clients → Create client: application type "Desktop app", name "Orca Drive". Create.',
    '9. In your last message, give me the Client ID and the Client secret of the "Orca Drive" client, each in its own code block (Google shows the secret only once: copy it from the dialog right after Create).',
    '',
    'Rules:',
    '- If a step looks different from what I wrote, find the closest match and tell me what you did.',
    '- Stop and ask me before anything that costs money, needs a payment method, or asks to verify the app with Google.',
    '- Do not change or delete any other project, client or setting.',
    '- Do not send the ID or the secret anywhere. Only show them to me in your last message.'
  ].join('\n')
}
