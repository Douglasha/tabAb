# Guia de Publicação na Microsoft Edge Add-ons (e Instalação Local)

Este projeto suporta **ambos os modelos** ao mesmo tempo:

1. **Instalação local (Windows e Linux — Chrome, Edge e Brave):** basta usar a pasta do projeto (ou extrair o arquivo `dist/tabab-slideshow-v1.0.0.zip`) e carregar em **Extensões → Modo do desenvolvedor → Carregar sem compactação**.
2. **Publicação na Microsoft Edge Add-ons (Gratuita):** envie o arquivo `dist/tabab-slideshow-v1.0.0.zip` no Partner Center da Microsoft.

---

## Como gerar o `.zip` atualizado (sempre que alterar o código)

1. Atualize o campo `"version"` em `manifest.json` (ex.: `"1.0.1"`).
2. Execute no terminal na raiz do projeto:

```bash
python build_release.py
```

O arquivo limpo (com `manifest.json` na raiz e sem arquivos desnecessários) será salvo em `dist/tabab-slideshow-v<versão>.zip`.

---

## Passo a passo — Microsoft Edge Add-ons

1. Acesse o **Microsoft Partner Center**: https://partner.microsoft.com/dashboard/microsoftedge
2. Faça login com uma conta Microsoft e conclua o cadastro gratuito no programa **Microsoft Edge**.
3. Clique em **Criar nova extensão** (*Create new extension*).
4. Em **Pacotes** (*Packages*), faça upload do arquivo:
   - `dist/tabab-slideshow-v1.0.0.zip`
5. Em **Propriedades** (*Properties*):
   - **Categoria:** Produtividade (*Productivity*)
   - **Privacidade:** A extensão **não coleta, não armazena externamente e não transmite** nenhum dado do usuário (todo o estado fica apenas no armazenamento local/sessão do próprio navegador).
6. Em **Listagens da Loja** (*Store listings* — Português Brasil):
   - **Nome:** `TabAb Slideshow`
   - **Logo 300×300:** envie o arquivo pronto `store-assets/logo-300x300.png`.
   - **Captura de tela (obrigatória — 1280×800 ou 640×400):** abra o popup da extensão no Edge e tire um print mostrando o painel aberto sobre suas abas.
   - **Resumo curto (até 132 caracteres):**
     > Alterna abas automaticamente em múltiplas janelas independentes, com atualização em 2º plano e pausa inteligente ao interagir.
   - **Descrição completa (pronta para copiar):**

```text
TabAb Slideshow alterna automaticamente entre as abas abertas do navegador em intervalos configuráveis — com suporte completo para múltiplas janelas rodando de forma totalmente independente.

Ideal para painéis de monitoramento, dashboards (Power BI, Grafana, Looker Studio), equipes ágeis, múltiplos monitores e quiosques.

Principais recursos:
• Múltiplas janelas independentes: cada janela mantém seu próprio intervalo, configuração e status (ativo, pausado ou parado).
• Pausa inteligente por interação: detecta automaticamente movimento de mouse, cliques, teclado, rolagem e troca manual de aba — inclusive dentro de iframes — pausando apenas a janela em uso e retomando sozinho após o tempo configurado de inatividade.
• Atualização em segundo plano sem piscar: recarrega abas ocultas antes de exibi-las (ou após sair delas), evitando telas em branco e dados obsoletos.
• Ícone dinâmico por janela: indica visualmente na barra de ferramentas se o slideshow está ativo (verde + contagem), pausado (âmbar) ou parado (cinza) em cada janela.
• Modo clique direto opcional, autoinício ao abrir o navegador e atalhos de teclado (Alt+Shift+S e Alt+Shift+R) compatíveis com tela cheia (F11).
• 100% local e privado: nenhum dado de navegação sai do seu computador.
```

---

## Notas para Certificação / Justificativa das Permissões

No campo **Notas para certificação** (*Notes for certification*) do Partner Center, você pode colar o texto abaixo (em inglês ou português — em inglês costuma agilizar a revisão da Microsoft):

```text
TabAb Slideshow is a 100% local Manifest V3 tab rotator for dashboards and multi-window monitoring screens. No user data is collected or transmitted externally.

How to test:
1. Open 2 or more web tabs in an Edge window.
2. Click the pinned TabAb Slideshow icon and click "Iniciar Slideshow" (default 15s, or set to 5s for fast testing).
3. Observe tabs rotating automatically and optional background reload before switching.
4. Move the mouse, click, scroll, or type on the active tab: the slideshow pauses automatically for that window only and displays a small resume pill, resuming automatically after inactivity (or immediately when clicking "Retomar").

Permission justifications:
- tabs: Required to list tabs per window, switch active tabs on schedule, reload background tabs, and exclude internal browser pages.
- storage: Required to persist user preferences (chrome.storage.local) and per-window runtime slideshow state (chrome.storage.session).
- alarms: Required as an MV3 watchdog heartbeat to keep scheduled tab rotation reliable if the service worker suspends.
- offscreen: Required to run a lightweight 1-second timer only while at least one slideshow is active, enabling sub-minute intervals (e.g., 5s–15s) reliably in MV3; automatically closed when idle.
- scripting & host_permissions (http://*/*, https://*/*): Required to inject the user-interaction detector (content.js) into already-open tabs and embedded dashboard iframes (such as Power BI / Grafana) when starting a slideshow, so tab rotation pauses immediately while a user interacts with a dashboard.
- contextMenus: Required to provide quick start/stop/resume actions when right-clicking the toolbar icon.
```
