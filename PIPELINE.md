# Pipeline de construção

1. Implementar mudanças pequenas sobre o próximo item de STATUS.md.
2. Executar `npm ci` e `npm run check`.
3. Quando houver SQL, rodar teste transacional de isolamento e revisar advisors.
4. Testar integração real somente com dados fictícios e credenciais de ambiente.
5. Registrar evidência e limitações em STATUS.md.
6. Commitar código, lockfile, migrations e documentação, sem secrets.
7. CI repete lint, typecheck, build e testes. Workers Builds acompanha main e pode disparar deploy a cada commit; nunca assumir publicação antes de verificá-la.
8. Depois de M1 validado, implementar tools/estados e Evolution. Agenda e dashboard seguem o ROADMAP.
