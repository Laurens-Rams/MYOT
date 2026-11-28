// Free typing uses the local Piano Genie pitch decoder with an equal prior over
// its eight control inputs. Evaluate them as one batch, then advance only the
// recurrent state associated with the chosen pitch. Key indices here are 0–87.
function freeGenieKey(model, keys, temperature) {
  const sample = logits => temperature === 0 || logits.size === 1
    ? tf.argMax(logits) : tf.multinomial(tf.div(logits, temperature), 1).reshape([]);
  const old = model.lastState;
  model.time = new Date();
  model.button = 0;
  const result = tf.tidy(() => {
    // The vendor builds the previous-pitch and elapsed-time features. Only
    // feature zero (the control value) differs between candidate rows.
    const history = model.getRnnInputFeats().slice([1]).reshape([1, -1]).tile([8, 1]);
    const inputs = tf.concat([tf.linspace(-1, 1, 8).reshape([8, 1]), history], 1);
    const dense = (x, layer) => tf.add(tf.matMul(x, model.modelVars[layer+'/kernel']), model.modelVars[layer+'/bias']);
    const repeat = tensors => tensors.map(t => t.tile([8, 1]));
    const [c, h] = tf.multiRNNCell(model.decLSTMCells, dense(inputs, 'phero_model/decoder/rnn_input/dense'),
      repeat(old.c), repeat(old.h));
    const logits = dense(h[h.length-1], 'phero_model/decoder/pitches/dense');
    const logProbs = tf.logSoftmax(logits, 1);
    const allowed = tf.tensor1d(keys, 'int32');
    // Sum probabilities over controls before conditioning on the allowed keys.
    // The common factor 1/8 cancels when sampling or taking the argmax.
    const scores = tf.gather(tf.logSumExp(logProbs, 0), allowed);
    const key = tf.gather(allowed, sample(scores));
    const controls = tf.gather(logProbs, key, 1);
    const row = (temperature === 0 ? tf.argMax(controls) : tf.multinomial(controls, 1)).reshape([1]);
    const selected = tensors => tensors.map(t => tf.gather(t, row));
    return {key:key.dataSync()[0], state:{c:selected(c), h:selected(h)}};
  });
  tf.dispose(old);
  model.lastState = result.state;
  model.overrideLastOutput(result.key);
  return result.key;
}
