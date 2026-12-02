"""ИНН check digits: 10 digits for legal entities, 12 for individuals (ИП, КФХ)."""


def valid_inn(inn: str | None) -> bool:
    if not inn or not inn.isdigit() or len(inn) not in (10, 12):
        return False
    digits = [int(c) for c in inn]

    def check(weights: list[int], upto: int) -> int:
        return sum(w * d for w, d in zip(weights, digits[:upto], strict=True)) % 11 % 10

    if len(inn) == 10:
        return check([2, 4, 10, 3, 5, 9, 4, 6, 8], 9) == digits[9]
    return (
        check([7, 2, 4, 10, 3, 5, 9, 4, 6, 8], 10) == digits[10]
        and check([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8], 11) == digits[11]
    )
