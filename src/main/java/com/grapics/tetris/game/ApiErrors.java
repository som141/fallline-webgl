package com.grapics.tetris.game;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.core.exc.InputCoercionException;
import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.exc.MismatchedInputException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice(assignableTypes = GameApi.class)
class ApiErrors {
    record ErrorBody(Instant timestamp, int status, String error, String code, String message,
                     String path, List<ApiFailure.Detail> details) {}

    private static final Map<String, String> FIELD_MESSAGES = Map.of(
            "score", "점수는 0부터 100000000 사이의 정수여야 합니다.",
            "level", "레벨은 1부터 1000 사이의 정수여야 합니다.",
            "linesCleared", "제거한 줄 수는 0부터 100000 사이의 정수여야 합니다."
    );

    private final Clock clock;

    ApiErrors(Clock clock) {
        this.clock = clock;
    }

    @ExceptionHandler(ApiFailure.class)
    ResponseEntity<ErrorBody> handle(ApiFailure failure, HttpServletRequest request) {
        HttpStatus status = failure.status;
        return ResponseEntity.status(status).body(new ErrorBody(clock.instant(), status.value(), status.getReasonPhrase(),
                failure.code, failure.getMessage(), request.getRequestURI(), failure.details));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ErrorBody> validation(MethodArgumentNotValidException error, HttpServletRequest request) {
        var details = error.getBindingResult().getFieldErrors().stream()
                .map(field -> new ApiFailure.Detail(field.getField(), field.getDefaultMessage()))
                .toList();
        String field = details.isEmpty() ? "" : details.getFirst().field();
        return handle(new ApiFailure(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR",
                FIELD_MESSAGES.getOrDefault(field, "필수 값을 확인해 주세요."), details), request);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ErrorBody> unreadable(HttpMessageNotReadableException error, HttpServletRequest request) {
        if (error.getCause() instanceof JsonMappingException mapping && !mapping.getPath().isEmpty()
                && (mapping instanceof MismatchedInputException || mapping.getCause() instanceof InputCoercionException)) {
            String field = mapping.getPath().getLast().getFieldName();
            String message = "nickname".equals(field) ? "닉네임은 문자열이어야 합니다."
                    : FIELD_MESSAGES.getOrDefault(field == null ? "" : field, "요청 값의 자료형을 확인해 주세요.");
            var details = field == null ? List.<ApiFailure.Detail>of() : List.of(new ApiFailure.Detail(field, message));
            return handle(new ApiFailure(HttpStatus.BAD_REQUEST, "INVALID_TYPE", message, details), request);
        }
        return handle(new ApiFailure(HttpStatus.BAD_REQUEST, "INVALID_JSON",
                "요청 본문은 유효한 JSON 객체여야 합니다.", List.of()), request);
    }
}
