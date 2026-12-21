using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace ESS.MultiGameNotifications.Utilities
{
    /// <summary>
    /// Compact, zero-dependency, IL2CPP-safe RFC-8259 JSON serializer and parser used across
    /// Runtime DTOs, native Android bridge envelopes, and Editor google-services.json validation.
    /// Avoids external Newtonsoft dependencies and native UnityEngine.JsonUtility ECall limitations.
    /// </summary>
    public static class ESSJsonCodec
    {
        public static string SerializeObject(IDictionary<string, object> fields)
        {
            var sb = new StringBuilder(256);
            WriteValue(sb, fields);
            return sb.ToString();
        }

        public static string EscapeString(string value)
        {
            if (string.IsNullOrEmpty(value))
            {
                return string.Empty;
            }

            var sb = new StringBuilder(value.Length + 8);
            for (int i = 0; i < value.Length; i++)
            {
                char c = value[i];
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20)
                        {
                            sb.Append("\\u");
                            sb.Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        }
                        else
                        {
                            sb.Append(c);
                        }
                        break;
                }
            }

            return sb.ToString();
        }

        public static bool TryParse(string json, out object root, out string error)
        {
            root = null;
            error = null;
            if (string.IsNullOrWhiteSpace(json))
            {
                error = "JSON input is empty.";
                return false;
            }

            var parser = new Parser(json);
            if (!parser.TryParseRoot(out root, out error))
            {
                root = null;
                return false;
            }

            return true;
        }

        public static Dictionary<string, object> ParseObject(string json, out string error)
        {
            if (!TryParse(json, out object root, out error))
            {
                return null;
            }

            if (root is Dictionary<string, object> dict)
            {
                return dict;
            }

            error = "JSON root must be an object.";
            return null;
        }

        public static string GetString(Dictionary<string, object> obj, string key)
        {
            if (obj == null || !obj.TryGetValue(key, out object val) || val == null)
            {
                return null;
            }

            return val as string ?? Convert.ToString(val, CultureInfo.InvariantCulture);
        }

        public static bool GetBool(Dictionary<string, object> obj, string key, bool fallback = false)
        {
            if (obj == null || !obj.TryGetValue(key, out object val) || val == null)
            {
                return fallback;
            }

            if (val is bool b)
            {
                return b;
            }

            return bool.TryParse(Convert.ToString(val, CultureInfo.InvariantCulture), out bool parsed)
                ? parsed
                : fallback;
        }

        public static Dictionary<string, object> GetObject(Dictionary<string, object> obj, string key)
        {
            if (obj == null || !obj.TryGetValue(key, out object val))
            {
                return null;
            }

            return val as Dictionary<string, object>;
        }

        public static List<object> GetArray(Dictionary<string, object> obj, string key)
        {
            if (obj == null || !obj.TryGetValue(key, out object val))
            {
                return null;
            }

            return val as List<object>;
        }

        private static void WriteValue(StringBuilder sb, object value)
        {
            if (value == null)
            {
                sb.Append("null");
                return;
            }

            if (value is string s)
            {
                sb.Append('"').Append(EscapeString(s)).Append('"');
                return;
            }

            if (value is bool b)
            {
                sb.Append(b ? "true" : "false");
                return;
            }

            if (value is int i)
            {
                sb.Append(i.ToString(CultureInfo.InvariantCulture));
                return;
            }

            if (value is long l)
            {
                sb.Append(l.ToString(CultureInfo.InvariantCulture));
                return;
            }

            if (value is double d)
            {
                sb.Append(d.ToString(CultureInfo.InvariantCulture));
                return;
            }

            if (value is IDictionary<string, object> dict)
            {
                sb.Append('{');
                bool first = true;
                foreach (var kv in dict)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append('"').Append(EscapeString(kv.Key)).Append("\":");
                    WriteValue(sb, kv.Value);
                }
                sb.Append('}');
                return;
            }

            if (value is IEnumerable<string> strList)
            {
                sb.Append('[');
                bool first = true;
                foreach (var item in strList)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    WriteValue(sb, item);
                }
                sb.Append(']');
                return;
            }

            sb.Append('"').Append(EscapeString(Convert.ToString(value, CultureInfo.InvariantCulture))).Append('"');
        }

        private sealed class Parser
        {
            private readonly string _text;
            private int _pos;

            public Parser(string text)
            {
                _text = text;
            }

            public bool TryParseRoot(out object value, out string error)
            {
                SkipWhitespace();
                if (!TryParseValue(out value, out error))
                {
                    return false;
                }

                SkipWhitespace();
                if (_pos < _text.Length)
                {
                    error = $"Unexpected trailing character at index {_pos}.";
                    return false;
                }

                return true;
            }

            private bool TryParseValue(out object value, out string error)
            {
                value = null;
                error = null;
                SkipWhitespace();

                if (_pos >= _text.Length)
                {
                    error = "Unexpected end of JSON input.";
                    return false;
                }

                char c = _text[_pos];
                switch (c)
                {
                    case '{': return TryParseObject(out value, out error);
                    case '[': return TryParseArray(out value, out error);
                    case '"':
                        if (TryParseString(out string str, out error))
                        {
                            value = str;
                            return true;
                        }
                        return false;
                    case 't': return TryParseLiteral("true", true, out value, out error);
                    case 'f': return TryParseLiteral("false", false, out value, out error);
                    case 'n': return TryParseLiteral("null", null, out value, out error);
                    default:
                        if (c == '-' || (c >= '0' && c <= '9'))
                        {
                            return TryParseNumber(out value, out error);
                        }
                        error = $"Unexpected token '{c}' at index {_pos}.";
                        return false;
                }
            }

            private bool TryParseObject(out object value, out string error)
            {
                value = null;
                error = null;
                _pos++; // '{'
                var dict = new Dictionary<string, object>(StringComparer.Ordinal);
                SkipWhitespace();

                if (_pos < _text.Length && _text[_pos] == '}')
                {
                    _pos++;
                    value = dict;
                    return true;
                }

                while (_pos < _text.Length)
                {
                    SkipWhitespace();
                    if (_pos >= _text.Length || _text[_pos] != '"')
                    {
                        error = $"Expected property name string at index {_pos}.";
                        return false;
                    }

                    if (!TryParseString(out string key, out error))
                    {
                        return false;
                    }

                    SkipWhitespace();
                    if (_pos >= _text.Length || _text[_pos] != ':')
                    {
                        error = $"Expected ':' after property '{key}' at index {_pos}.";
                        return false;
                    }
                    _pos++;

                    if (!TryParseValue(out object propVal, out error))
                    {
                        return false;
                    }

                    dict[key] = propVal;
                    SkipWhitespace();

                    if (_pos < _text.Length && _text[_pos] == ',')
                    {
                        _pos++;
                        continue;
                    }

                    if (_pos < _text.Length && _text[_pos] == '}')
                    {
                        _pos++;
                        value = dict;
                        return true;
                    }

                    error = $"Expected ',' or '}}' at index {_pos}.";
                    return false;
                }

                error = "Unterminated JSON object.";
                return false;
            }

            private bool TryParseArray(out object value, out string error)
            {
                value = null;
                error = null;
                _pos++; // '['
                var list = new List<object>();
                SkipWhitespace();

                if (_pos < _text.Length && _text[_pos] == ']')
                {
                    _pos++;
                    value = list;
                    return true;
                }

                while (_pos < _text.Length)
                {
                    if (!TryParseValue(out object item, out error))
                    {
                        return false;
                    }

                    list.Add(item);
                    SkipWhitespace();

                    if (_pos < _text.Length && _text[_pos] == ',')
                    {
                        _pos++;
                        continue;
                    }

                    if (_pos < _text.Length && _text[_pos] == ']')
                    {
                        _pos++;
                        value = list;
                        return true;
                    }

                    error = $"Expected ',' or ']' at index {_pos}.";
                    return false;
                }

                error = "Unterminated JSON array.";
                return false;
            }

            private bool TryParseString(out string value, out string error)
            {
                value = null;
                error = null;
                _pos++; // opening '"'
                var sb = new StringBuilder();

                while (_pos < _text.Length)
                {
                    char c = _text[_pos++];
                    if (c == '"')
                    {
                        value = sb.ToString();
                        return true;
                    }

                    if (c == '\\')
                    {
                        if (_pos >= _text.Length)
                        {
                            error = "Unterminated escape sequence in JSON string.";
                            return false;
                        }

                        char esc = _text[_pos++];
                        switch (esc)
                        {
                            case '"': sb.Append('"'); break;
                            case '\\': sb.Append('\\'); break;
                            case '/': sb.Append('/'); break;
                            case 'b': sb.Append('\b'); break;
                            case 'f': sb.Append('\f'); break;
                            case 'n': sb.Append('\n'); break;
                            case 'r': sb.Append('\r'); break;
                            case 't': sb.Append('\t'); break;
                            case 'u':
                                if (_pos + 4 > _text.Length)
                                {
                                    error = "Incomplete unicode escape in JSON string.";
                                    return false;
                                }
                                string hex = _text.Substring(_pos, 4);
                                if (!int.TryParse(hex, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int code))
                                {
                                    error = $"Invalid unicode escape '\\u{hex}'.";
                                    return false;
                                }
                                sb.Append((char)code);
                                _pos += 4;
                                break;
                            default:
                                error = $"Invalid escape character '\\{esc}'.";
                                return false;
                        }
                    }
                    else
                    {
                        sb.Append(c);
                    }
                }

                error = "Unterminated JSON string.";
                return false;
            }

            private bool TryParseLiteral(string literal, object resolved, out object value, out string error)
            {
                value = null;
                error = null;
                if (_pos + literal.Length <= _text.Length &&
                    string.Compare(_text, _pos, literal, 0, literal.Length, StringComparison.Ordinal) == 0)
                {
                    _pos += literal.Length;
                    value = resolved;
                    return true;
                }

                error = $"Invalid JSON literal at index {_pos}.";
                return false;
            }

            private bool TryParseNumber(out object value, out string error)
            {
                value = null;
                error = null;
                int start = _pos;
                if (_text[_pos] == '-') _pos++;
                while (_pos < _text.Length && _text[_pos] >= '0' && _text[_pos] <= '9') _pos++;
                bool isFloat = false;
                if (_pos < _text.Length && _text[_pos] == '.')
                {
                    isFloat = true;
                    _pos++;
                    while (_pos < _text.Length && _text[_pos] >= '0' && _text[_pos] <= '9') _pos++;
                }
                if (_pos < _text.Length && (_text[_pos] == 'e' || _text[_pos] == 'E'))
                {
                    isFloat = true;
                    _pos++;
                    if (_pos < _text.Length && (_text[_pos] == '+' || _text[_pos] == '-')) _pos++;
                    while (_pos < _text.Length && _text[_pos] >= '0' && _text[_pos] <= '9') _pos++;
                }

                string slice = _text.Substring(start, _pos - start);
                if (!isFloat && long.TryParse(slice, NumberStyles.Integer, CultureInfo.InvariantCulture, out long l))
                {
                    value = l;
                    return true;
                }

                if (double.TryParse(slice, NumberStyles.Float, CultureInfo.InvariantCulture, out double d))
                {
                    value = d;
                    return true;
                }

                error = $"Invalid JSON number '{slice}' at index {start}.";
                return false;
            }

            private void SkipWhitespace()
            {
                while (_pos < _text.Length)
                {
                    char c = _text[_pos];
                    if (c == ' ' || c == '\t' || c == '\r' || c == '\n')
                    {
                        _pos++;
                    }
                    else
                    {
                        break;
                    }
                }
            }
        }
    }
}
