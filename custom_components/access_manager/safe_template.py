"""Which templates a member may render: those that read nothing from Home Assistant.

Members are refused `render_template`, because any template can read every entity's state.
A dashboard card often only greets them ("Welcome {{ user }}"): such a template uses nothing
but the variables the card itself sent (the user's name, the card's config), so rendering it
reveals nothing. A template passes only when every name in it is one of those variables and it
uses no function calls, loops or assignments, and only plain text filters.
"""
from jinja2 import Environment, nodes
from jinja2.exceptions import TemplateSyntaxError

FILTERS = {"upper", "lower", "title", "capitalize", "trim", "default", "d", "replace", "length",
           "string", "int", "float", "round", "truncate", "first", "last", "join", "e", "escape"}
TESTS = {"defined", "undefined", "none", "string", "number"}
ALLOWED = (nodes.Template, nodes.Output, nodes.TemplateData, nodes.Const, nodes.Name, nodes.If,
           nodes.CondExpr, nodes.Compare, nodes.Operand, nodes.And, nodes.Or, nodes.Not, nodes.Concat,
           nodes.Filter, nodes.Test, nodes.Getattr, nodes.Getitem, nodes.Tuple, nodes.List,
           nodes.Add, nodes.Sub, nodes.Mul, nodes.Div, nodes.FloorDiv, nodes.Mod, nodes.Neg, nodes.Pos)
_ENV = Environment()


def only_variables(template, variables):
    """True when rendering `template` can only show what `variables` already hold."""
    if not isinstance(template, str):
        return False
    names = set(variables) if isinstance(variables, dict) else set()
    try:
        tree = _ENV.parse(template)
    except TemplateSyntaxError:
        return False
    for node in tree.find_all(nodes.Node):
        if not isinstance(node, ALLOWED):
            return False
        if isinstance(node, nodes.Name) and (node.ctx != "load" or node.name not in names):
            return False
        if isinstance(node, nodes.Filter) and node.name not in FILTERS:
            return False
        if isinstance(node, nodes.Test) and node.name not in TESTS:
            return False
        if isinstance(node, nodes.Getattr) and node.attr.startswith("_"):
            return False
    return True
