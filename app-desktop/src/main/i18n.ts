// The few strings the main process shows itself (native dialogs, update progress).
// The renderer has its own, larger table in src/renderer/js/i18n.ts.
type MainKey =
  | 'selectRomFolder'
  | 'selectRomFile'
  | 'selectRomFiles'
  | 'selectExecutable'
  | 'selectAvatar'
  | 'selectCover'
  | 'gameRoms'
  | 'allFiles'
  | 'images'
  | 'upToDate'
  | 'updateNotes'
  | 'updConnecting'
  | 'updDownloadingOf'
  | 'updDownloading'
  | 'updDone'
  | 'updSaved'
  | 'updRestart'
  | 'updNextTime'
  | 'squadCalled';

const TEXT: Record<'pt-BR' | 'en', Record<MainKey, string>> = {
  'pt-BR': {
    selectRomFolder: 'Escolha a pasta de jogos',
    selectRomFile: 'Escolha o arquivo do jogo',
    selectRomFiles: 'Escolha os arquivos de jogo para importar',
    selectExecutable: 'Escolha o executável do {name}',
    selectAvatar: 'Escolha a foto de perfil',
    selectCover: 'Escolha a imagem da capa',
    gameRoms: 'Jogos',
    allFiles: 'Todos os arquivos',
    images: 'Imagens',
    upToDate: 'Seu Capivarii está atualizado.',
    updateNotes: 'Traz as últimas melhorias do Capivarii.',
    updConnecting: 'Conectando para baixar {name}...',
    updDownloadingOf: 'Baixando atualização ({done} MB de {total} MB)...',
    updDownloading: 'Baixando atualização ({done} MB)...',
    updDone: 'Atualização baixada! Abrindo o instalador...',
    updSaved: 'Atualização baixada! Abra o arquivo para instalar.',
    updRestart: 'Atualizado! Reabrindo o Capivarii...',
    updNextTime: 'Atualizado! A versão nova abre na próxima vez.',
    squadCalled: '{name} te chamou para o squad. Clique para responder.',
  },
  en: {
    selectRomFolder: 'Select ROM folder',
    selectRomFile: 'Select game ROM file',
    selectRomFiles: 'Select game ROM files to import',
    selectExecutable: 'Select {name} executable',
    selectAvatar: 'Select profile picture',
    selectCover: 'Select the cover image',
    gameRoms: 'Game ROMs',
    allFiles: 'All files',
    images: 'Images',
    upToDate: 'Your Capivarii installation is up to date.',
    updateNotes: 'Includes the latest Capivarii improvements.',
    updConnecting: 'Connecting to download {name}...',
    updDownloadingOf: 'Downloading update ({done} MB / {total} MB)...',
    updDownloading: 'Downloading update ({done} MB)...',
    updDone: 'Update downloaded! Opening installer...',
    updSaved: 'Update downloaded! Open the file to install it.',
    updRestart: 'Updated! Opening Capivarii again...',
    updNextTime: 'Updated! The new version opens next time.',
    squadCalled: '{name} called you to the squad. Click to answer.',
  },
};

export function mainText(language: string | undefined, key: MainKey, params?: Record<string, string>): string {
  const table = language === 'en' ? TEXT.en : TEXT['pt-BR'];
  let text = table[key] || TEXT.en[key] || key;
  for (const [k, v] of Object.entries(params || {})) text = text.split(`{${k}}`).join(v);
  return text;
}
