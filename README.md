# ZBricks

Site gratuito que transforma um modelo 3D em uma versão de tijolinhos de montar, com um manual em PDF. Tudo roda no navegador: o arquivo não é enviado para nenhum servidor.

## Etapas

1. Base: envio do arquivo e prévia 3D
2. Blocos: converter o modelo em uma grade de tijolos
3. Peças: juntar os blocos em 1x1, 1x2, 2x2 e 2x4
4. Estabilidade: prender peças soltas, firmar emendas fracas e conferir se o modelo para em pé
5. Manual em PDF: lista de peças e uma página por camada, com as peças novas em destaque

## Rodar no computador

Precisa do Node.js 22 ou mais novo.

```bash
npm install
npm run dev
```

Outros comandos: `npm test` roda os testes e `npm run build` gera o site em `dist/`.
