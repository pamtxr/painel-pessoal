MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]


def nome_mes(ano_mes):
    return f"{MESES[int(ano_mes[5:7]) - 1]} de {ano_mes[:4]}"


def data_br(iso):
    return f"{iso[8:10]}/{iso[5:7]}/{iso[:4]}"


def meios_pagamento(carteiras, cartoes):
    """How a purchase can be paid: {key: (label, wallet_id, card_id)}."""
    meios = {f"conta:{c['id']}": (f"🏦 {c['name']}", c["id"], None) for c in carteiras}
    meios.update({f"cartao:{c['id']}": (f"💳 {c['name']}", None, c["id"]) for c in cartoes})
    return meios


def chave_meio(wallet_id, card_id):
    return f"cartao:{card_id}" if card_id else f"conta:{wallet_id}"
