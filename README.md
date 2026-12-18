# FM LP 1.3

[Abrir o FM LP](https://benedo90.github.io/fm-lp/) · [Guia de uso e migração](LEIA-ME.txt)

Player de música pessoal para Windows, iPhone, Android e navegadores. Cada pessoa importa suas próprias músicas e mantém no aparelho as playlists, favoritas, tags e escutas. O player funciona sem cadastro e sem assinatura. Compartilhe o link acima com amigos. Seus arquivos e seu histórico ficam fora do site publicado.

## Instalar e ouvir na rua

1. No iPhone, abra o link no Safari e escolha **Compartilhar → Adicionar à Tela de Início**. Ative **Abrir como App da Web** se a opção aparecer. No Android, abra o link no Chrome e escolha **Instalar aplicativo**.
2. Abra pelo novo ícone e espere **Offline pronto**. Em **Mais → Importar**, selecione as músicas que quer guardar nesse aparelho.
3. Feche o app, ative o modo avião e abra de novo. Confira se as suas faixas tocam antes de sair. O computador pode estar desligado.

No navegador, os áudios ficam no IndexedDB do perfil usado para importar. Guarde cópias dos originais. Limpar os dados do site, remover o app ou perder o armazenamento local pode apagar a coleção.

## Migrar de outro endereço

Antes de remover o app antigo, abra nele **Mais → Dispositivos → Exportar dados** e guarde o JSON em local privado. No novo ícone, importe os áudios originais e depois use **Mais → Dispositivos → Restaurar dados**. Confira as playlists e as escutas. O JSON não contém músicas. Um backup completo substitui o histórico e a organização locais. Para mesclar apenas o histórico, use **Combinar escutas**.

## Windows

Extraia o ZIP do Windows x64 inteiro. Mantenha `FM LP.exe` junto de `WebView2Loader.dll` e abra o executável. O aplicativo usa o [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) e conserva o identificador `com.musicplayer.app` das versões anteriores. Veja o [guia](LEIA-ME.txt) para migrar de uma versão de desenvolvimento, gerar colagens de capas ou usar o controle remoto na rede local.

## Escutas em vários aparelhos

Em **Dispositivos**, dê um nome a cada aparelho. Use **Exportar escutas** ou **Compartilhar escutas** e, no outro aparelho, **Combinar escutas**. Repita no sentido inverso para atualizar os dois. O player combina registros repetidos pelo identificador da escuta e guarda até 8 mil registros.

No aplicativo Windows, use **Escolher pasta** para acompanhar uma pasta privada, por exemplo no Google Drive para computador. Com a atualização automática habilitada e o player aberto, o aplicativo combina os arquivos `FM-LP-Escutas*.json` a cada 90 segundos e ao pausar. No celular, a troca por arquivo é manual. Se o Drive não aparecer no seletor, salve uma cópia local do JSON pelo próprio Drive. Para transferir músicas, importe os arquivos de áudio separadamente.

## Desenvolvimento

Use Node.js 24 e execute `npm ci` na raiz do projeto. Para o aplicativo Windows, instale também Rust estável, as ferramentas de compilação do Visual Studio com C++ e o WebView2 Runtime. A importação opcional por link autorizado usa yt-dlp e FFmpeg disponíveis no PATH.

| Comando | Resultado |
| --- | --- |
| `npm run dev` | Abre o servidor de desenvolvimento na porta 1420. |
| `npm run tauri dev` | Executa o app de desktop em desenvolvimento. |
| `npm run tauri build` | Compila o aplicativo de desktop e gera os instaladores. |
| `npm run build:pwa` | Gera o site estático instalável em `dist-pwa/`. |
| `npm run portable` | Gera um único HTML em `web/index.html` para uso local em um navegador compatível. |

Para atualizar o site, publique o **conteúdo** de `dist-pwa/` na raiz da branch `gh-pages` ou em outra hospedagem estática HTTPS. A versão web usa caminhos relativos e dispensa um servidor de aplicação. Preserve o endereço ao atualizar para que os perfis existentes continuem com acesso ao armazenamento local. Não inclua arquivos de usuários na publicação.

## Testes

Execute `npm test` e `npm run test:pwa`. Para os testes de navegador, gere também o HTML portátil e instale Playwright para Python, Chromium e FFmpeg. Defina `CHROME_BIN` se precisar indicar o caminho do Chromium.

```sh
npm run portable
python tests/smoke.py
python tests/collage.py
python tests/offline.py
```

O teste offline serve a PWA em uma subpasta, importa áudio, desliga o servidor e reabre o player sem rede. Os créditos de terceiros estão em [CREDITOS.txt](CREDITOS.txt).
