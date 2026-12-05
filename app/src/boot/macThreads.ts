import koffi from 'koffi';
import type { ProcessThreads, Raised } from './quitThreads';

const userInitiated = 0x19;

export function macThreads(): ProcessThreads {
  const system = koffi.load('/usr/lib/libSystem.B.dylib');
  const taskSelf = system.func('uint32_t task_self_trap()');
  const taskThreads = system.func(
    'int task_threads(uint32_t task, _Out_ void **threads, _Out_ uint32_t *count)',
  );
  const pthreadOf = system.func(
    'void *pthread_from_mach_thread_np(uint32_t thread)',
  );
  const override = system.func(
    'void *pthread_override_qos_class_start_np(void *thread, uint32_t qos, int relpri)',
  );
  return {
    list: () => {
      const listed: unknown[] = [null];
      const count = [0];
      const result: unknown = taskThreads(taskSelf(), listed, count);
      if (result !== 0) {
        throw new Error(`task_threads returned ${String(result)}`);
      }
      const decoded: unknown = koffi.decode(
        listed[0],
        'uint32_t',
        count[0] ?? 0,
      );
      return decoded instanceof Uint32Array ? [...decoded] : [];
    },
    raise: (port): Raised => {
      const thread: unknown = pthreadOf(port);
      return thread === null
        ? 'no pthread'
        : override(thread, userInitiated, 0) === null
          ? 'refused'
          : 'raised';
    },
  };
}
