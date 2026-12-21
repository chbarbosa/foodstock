import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const modules = ['identity', 'restaurant', 'inventory', 'notification'];
const boundaryMessage = 'Use an approved public interface; cross-module internals are private.';

export default defineConfig(
  { ignores: ['dist/', 'coverage/', 'src/generated/'] },
  {
    files: ['**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
  },
  ...modules.map((owner) => ({
    files: [`src/${owner}/**/*.ts`],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          // Unknown bare specifiers could be aliases to another module.
          regex: '^(?!\\.{1,2}/|node:|@nestjs/(?:common|core|platform-express)(?:/|$)|@prisma/(?:adapter-pg|client)(?:/|$)|(?:pg|reflect-metadata|rxjs)(?:/|$)).+',
          message: 'Use relative imports or an approved external package; unknown aliases are not allowed.',
        }, ...modules.filter((target) => target !== owner).map((target) => ({
          // Only these two Identity files are approved cross-module entry points.
          regex: target === 'identity'
            ? '(^|[/@])identity($|/(?!identity(?:\\.module|-authentication)(?:\\.(?:js|ts))?$))'
            : `(^|[/@])${target}($|/)`,
          message: boundaryMessage,
        }))],
      }],
      // Keep non-static loading from bypassing import restrictions. The single
      // existing generated-client load is needed by Identity's database adapter.
      'no-restricted-syntax': ['error',
        { selector: 'ImportExpression', message: 'Dynamic imports are not allowed in domain modules.' },
        { selector: 'TSImportEqualsDeclaration', message: 'Use static imports in domain modules.' },
        { selector: "CallExpression[callee.name='require']:not([arguments.0.value='../generated/prisma/client'])", message: 'Use static imports in domain modules.' },
        { selector: "TSImportType:not([argument.literal.value='../generated/prisma/client'])", message: 'Use static type imports in domain modules.' },
      ],
    },
  })),
);
