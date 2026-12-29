import { buildApp } from './app';
import { isChantConverterAvailable } from './audio';
import { defaultAdminPin, loadConfig } from './config';

async function main(): Promise<void> {
  const config = loadConfig();
  const built = await buildApp(config, { enableBots: true });

  try {
    await built.app.listen({ port: config.port, host: config.host });
  } catch (err) {
    const anyErr = err as { code?: string; message?: string };
    if (anyErr?.code === 'EADDRINUSE') {
      console.error(
        `\nEl puerto ${config.port} ya está en uso. Cierra la otra instancia o define otro puerto con la variable PORT.\n`,
      );
    } else {
      console.error('\nNo se pudo iniciar el servidor:', anyErr?.message ?? err);
    }
    await built.close();
    process.exitCode = 1;
    return;
  }

  const lines = [
    '',
    '==============================================',
    '  Premiación en la Finca',
    '==============================================',
    `  App participantes : http://localhost:${config.port}/`,
    `  Panel admin       : http://localhost:${config.port}/admin`,
    `  Puerto            : ${config.port}`,
    `  Datos             : ${config.dataDir}`,
    config.testMode
      ? '  MODO              : PRUEBA (base separada data/pruebas)'
      : '  MODO              : EVENTO REAL',
  ];
  if (!isChantConverterAvailable()) {
    lines.push('  AVISO             : falta ffmpeg (corre "npm install" con internet) para los cánticos');
  }
  if (!config.quiet) console.log(lines.join('\n'));
  if (!config.quiet) {
    console.log(
      '  PIN del panel: el definido al instalar. Si nunca lo cambiaste, el PIN por defecto es 2468.\n',
    );
  }

  const shutdown = async (signal: string): Promise<void> => {
    if (!config.quiet) console.log(`\nCerrando servidor (${signal})…`);
    await built.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Error fatal al iniciar:', err);
  process.exit(1);
});
