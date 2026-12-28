# Meow Kart: guia para continuar o projeto

Jogo de kart 3D de gatos para navegador. React 19, Three.js 0.188, Vite 8, servidor Express com WebSocket.
Ponto salvo: commit `a3e070b`, "pista-2-jogavel", 28/12/2026.

## Como abrir
- Windows: instale o Node.js e dê dois cliques em `JOGAR.bat`. Na primeira vez ele baixa as dependências (precisa de internet).
- Manual: `npm install --legacy-peer-deps`, depois `npm run build` e `npm run start`. Abre em http://localhost:3000.
- Desenvolvimento: `npm run dev`. O servidor usa a pasta `dist` se ela estiver atualizada; senão, usa o Vite. A variável `PORT` troca a porta.
- As salas online precisam do `server.ts` rodando. Uma hospedagem só de arquivos estáticos não serve para o online.

## Onde está cada coisa
- `src/App.tsx`: telas e ligação geral.
- `src/components/`: menus, HUD, configurações, escolha de pista (`TrackPicker.tsx`) e perigos da pista (`TrackHazardToggles.tsx`).
- `src/game/gameEngine.ts`: motor do jogo (física, câmera, corrida, pódio, troca de pista). Os números de dirigibilidade ficam em `HANDLING`.
- `src/game/trackCore.ts`: formato comum das pistas (`TrackData`, `TrackEvents`).
- `src/game/trackBuilder.ts`: Pista 1 (vale).
- `src/game/desertTrack.ts`, `desertLandmarks.ts`, `desertKit.ts`, `desertEvents.ts`: Pista 2 (deserto), marcos, tempestades e armadilhas.
- `src/game/catItems.ts`, `catItemBox.ts`: itens e caixa de itens.
- `server.ts` e o `netClient.ts` em `src`: salas online.
- `public/models/`: modelos 3D `.glb`.

## O que já foi feito
- Tela inicial com jogar, configurações e ranking; modo visitante.
- HUD novo, com ajustes para celular, e opção de desligar óleo, água, novelos, tempestade e armadilhas.
- Dirigibilidade e drift refeitos; caixa de itens nova; pódio com os karts certos e close na taça.
- Pista 2 jogável e selecionável: esfinge de gato, salto na pirâmide, tempestades de areia e armadilhas para jogador e bots.
- Lista de salas ao vivo: quem está com o jogo aberto vê a sala nova.

## O que falta, em ordem
1. Pista 2: imagem lavada contra o sol na tela de escolha de piloto; painel de seleção cobrindo o kart; conferir a borda do túnel e os grãos da tempestade; conferir se as patas da esfinge e as chamas acertam os karts (nos testes nunca acertaram ninguém); testar noite, pódio e celular.
2. Testar as salas ao vivo com duas janelas reais (só foi testado com um segundo jogador simulado).
3. Otimização completa.
4. Testes completos nas duas pistas.
5. Versão final.

## Problemas conhecidos
- Login com Google falha em `localhost`: falta incluir `localhost` em Firebase Console > Authentication > Settings > Authorized domains. Se o jogo for para outro endereço, inclua esse também.
- No online, os novelos gigantes caem em lugares diferentes em cada computador, e os projéteis de leite e novelo não aparecem para os outros jogadores.

## Regras do dono
- Zero lag e carregamento rápido, sem perder qualidade gráfica; imagem limpa, sem granulado.
- Não trocar nem remover nenhum `.glb`.
- Manter os pilotos: Nenê #07, Banguela #9, Harry #14, Ozzy #13.
- Todo perigo tem aviso visível e defesa possível, e vale para jogador e bots.
- No online, tudo igual para todos. Ranking separado por pista.
- Pista 2 em circuito fechado, sem bifurcações, sentido horário. Referência: `referencia-pista-2.webp`.
