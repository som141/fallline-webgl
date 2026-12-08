package com.grapics.tetris.game;

import java.util.List;

import org.springframework.http.HttpStatus;

final class ApiFailure extends RuntimeException {
    record Detail(String field, String reason) {}

    final HttpStatus status;
    final String code;
    final List<Detail> details;

    ApiFailure(HttpStatus status, String code, String message, List<Detail> details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }

    static ApiFailure query(String field, String message) {
        return new ApiFailure(HttpStatus.BAD_REQUEST, "INVALID_QUERY_PARAM", message, List.of(new Detail(field, message)));
    }

    static ApiFailure validation(String field, String message) {
        return new ApiFailure(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", message, List.of(new Detail(field, message)));
    }
}
