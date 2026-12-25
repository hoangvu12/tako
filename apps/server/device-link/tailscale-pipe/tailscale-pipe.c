#define NAPI_VERSION 8
#include <node_api.h>
#include <stdlib.h>
#include <windows.h>

#define MAX_REQUEST_BYTES 1024
#define MAX_RESPONSE_BYTES (16 * 1024 * 1024)
#define FIRST_RESPONSE_BYTES (64 * 1024)

typedef struct {
  napi_async_work work;
  napi_deferred deferred;
  wchar_t pipe[MAX_PATH];
  char request[MAX_REQUEST_BYTES];
  size_t request_length;
  ULONGLONG deadline;
  char* response;
  DWORD response_length;
  DWORD error;
} Call;

typedef struct {
  HANDLE pipe;
  HANDLE done;
  ULONGLONG deadline;
} Connection;

static DWORD time_left(const Connection* connection) {
  ULONGLONG now = GetTickCount64();
  return now < connection->deadline ? (DWORD)(connection->deadline - now) : 0;
}

static DWORD connect_when_free(Connection* connection, const wchar_t* pipe) {
  for (;;) {
    connection->pipe = CreateFileW(pipe, GENERIC_READ | GENERIC_WRITE, 0, NULL, OPEN_EXISTING,
                                   FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, NULL);
    if (connection->pipe != INVALID_HANDLE_VALUE) return ERROR_SUCCESS;
    if (GetLastError() != ERROR_PIPE_BUSY) return GetLastError();
    DWORD left = time_left(connection);
    if (!left) return ERROR_TIMEOUT;
    if (!WaitNamedPipeW(pipe, left)) return GetLastError() == ERROR_SEM_TIMEOUT ? ERROR_TIMEOUT : GetLastError();
  }
}

static DWORD finish(Connection* connection, OVERLAPPED* operation, BOOL started, DWORD* moved) {
  if (!started && GetLastError() != ERROR_IO_PENDING) return GetLastError();
  DWORD left = time_left(connection);
  BOOL expired = !left || WaitForSingleObject(connection->done, left) != WAIT_OBJECT_0;
  if (expired) CancelIoEx(connection->pipe, operation);
  BOOL completed = GetOverlappedResult(connection->pipe, operation, moved, TRUE);
  if (expired) return ERROR_TIMEOUT;
  return completed ? ERROR_SUCCESS : GetLastError();
}

static DWORD send_request(Connection* connection, const Call* call) {
  OVERLAPPED operation = {.hEvent = connection->done};
  DWORD sent = 0;
  BOOL started = WriteFile(connection->pipe, call->request, (DWORD)call->request_length, NULL, &operation);
  DWORD error = finish(connection, &operation, started, &sent);
  if (error) return error;
  return sent == call->request_length ? ERROR_SUCCESS : ERROR_WRITE_FAULT;
}

static DWORD read_until_closed(Connection* connection, Call* call) {
  DWORD capacity = 0;
  for (;;) {
    if (call->response_length == capacity) {
      if (capacity == MAX_RESPONSE_BYTES) return ERROR_BUFFER_OVERFLOW;
      capacity = capacity ? capacity * 2 : FIRST_RESPONSE_BYTES;
      char* grown = realloc(call->response, capacity);
      if (!grown) return ERROR_NOT_ENOUGH_MEMORY;
      call->response = grown;
    }
    OVERLAPPED operation = {.hEvent = connection->done};
    DWORD received = 0;
    BOOL started = ReadFile(connection->pipe, call->response + call->response_length, capacity - call->response_length, NULL, &operation);
    DWORD error = finish(connection, &operation, started, &received);
    if (error == ERROR_BROKEN_PIPE) return ERROR_SUCCESS;
    if (error) return error;
    call->response_length += received;
  }
}

static DWORD exchange(Call* call) {
  Connection connection = {.deadline = call->deadline};
  DWORD error = connect_when_free(&connection, call->pipe);
  if (error) return error;
  connection.done = CreateEventW(NULL, TRUE, FALSE, NULL);
  if (connection.done) {
    error = send_request(&connection, call);
    if (!error) error = read_until_closed(&connection, call);
    CloseHandle(connection.done);
  } else {
    error = GetLastError();
  }
  CloseHandle(connection.pipe);
  return error;
}

static void execute(napi_env env, void* data) {
  Call* call = data;
  call->error = exchange(call);
}

static napi_value error_value(napi_env env, DWORD error) {
  napi_value code, message, value;
  napi_create_string_utf8(env, error == ERROR_TIMEOUT ? "ETIMEDOUT" : "EPIPE", NAPI_AUTO_LENGTH, &code);
  napi_create_string_utf8(env, error == ERROR_TIMEOUT ? "the pipe did not answer in time" : "the pipe call failed", NAPI_AUTO_LENGTH, &message);
  napi_create_error(env, code, message, &value);
  return value;
}

static void complete(napi_env env, napi_status status, void* data) {
  Call* call = data;
  napi_value text;
  if (status != napi_ok) {
    napi_reject_deferred(env, call->deferred, error_value(env, ERROR_OPERATION_ABORTED));
  } else if (call->error) {
    napi_reject_deferred(env, call->deferred, error_value(env, call->error));
  } else if (napi_create_string_utf8(env, call->response, call->response_length, &text) == napi_ok) {
    napi_resolve_deferred(env, call->deferred, text);
  } else {
    napi_reject_deferred(env, call->deferred, error_value(env, ERROR_NOT_ENOUGH_MEMORY));
  }
  napi_delete_async_work(env, call->work);
  free(call->response);
  free(call);
}

static BOOL read_arguments(napi_env env, napi_callback_info info, Call* call) {
  napi_value arguments[3];
  size_t count = 3, pipe_length, request_bytes;
  uint32_t timeout_ms;
  if (napi_get_cb_info(env, info, &count, arguments, NULL, NULL) != napi_ok || count != 3) return FALSE;
  if (napi_get_value_string_utf16(env, arguments[0], NULL, 0, &pipe_length) != napi_ok || pipe_length >= MAX_PATH) return FALSE;
  if (napi_get_value_string_utf8(env, arguments[1], NULL, 0, &request_bytes) != napi_ok || request_bytes >= MAX_REQUEST_BYTES) return FALSE;
  if (napi_get_value_uint32(env, arguments[2], &timeout_ms) != napi_ok) return FALSE;
  call->deadline = GetTickCount64() + timeout_ms;
  return napi_get_value_string_utf16(env, arguments[0], (char16_t*)call->pipe, MAX_PATH, &pipe_length) == napi_ok &&
         napi_get_value_string_utf8(env, arguments[1], call->request, MAX_REQUEST_BYTES, &call->request_length) == napi_ok;
}

static napi_value request(napi_env env, napi_callback_info info) {
  napi_value promise, name;
  Call* call = calloc(1, sizeof(Call));
  if (!call || !read_arguments(env, info, call)) {
    free(call);
    napi_throw_type_error(env, NULL, "request(pipe, request, timeoutMs)");
    return NULL;
  }
  if (napi_create_string_utf8(env, "tailscale-pipe", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_async_work(env, NULL, name, execute, complete, call, &call->work) != napi_ok) {
    free(call);
    napi_throw_error(env, NULL, "cannot create the work item");
    return NULL;
  }
  if (napi_create_promise(env, &call->deferred, &promise) != napi_ok || napi_queue_async_work(env, call->work) != napi_ok) {
    napi_delete_async_work(env, call->work);
    free(call);
    napi_throw_error(env, NULL, "cannot queue the work item");
    return NULL;
  }
  return promise;
}

NAPI_MODULE_INIT() {
  napi_value function;
  if (napi_create_function(env, "request", NAPI_AUTO_LENGTH, request, NULL, &function) != napi_ok ||
      napi_set_named_property(env, exports, "request", function) != napi_ok) return NULL;
  return exports;
}
