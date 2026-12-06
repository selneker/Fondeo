import { Global, Inject, Module } from '@nestjs/common';
import { AppConfig, loadConfig } from './app-config';

export const APP_CONFIG = Symbol('APP_CONFIG');

export function createConfigProvider(env: NodeJS.ProcessEnv = process.env) {
  return {
    provide: APP_CONFIG,
    useFactory: (): AppConfig => loadConfig(env),
  };
}

@Global()
@Module({
  providers: [createConfigProvider()],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}

export const InjectConfig = () => Inject(APP_CONFIG);
