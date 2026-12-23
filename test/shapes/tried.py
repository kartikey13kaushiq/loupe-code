class Reply:
    @property
    def reason_text(self):
        return "ok"

def load(x):
    try:
        y = int(x)
    except ValueError:
        return None
    else:
        y += 1
    return y

def show(r):
    return r.reason_text
